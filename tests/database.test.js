import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openDatabase } from '../database/store.js'
import { seedSampleLesson } from '../database/seed.js'
import {
  createLesson, publishLesson, openAttempt, submitAttempt, getSummary
} from '../database/queries.js'

// Testlerde yalnızca uydurma öğrenci numarası ve isim kullanılır.
const sample = JSON.parse(readFileSync(new URL('../docs/tek-tahta.json', import.meta.url), 'utf8'))
const OWNER = 'ogretmen-oturum-1'
const ALL_RIGHT = { q1: 1, q2: 2, q3: 0 }
const nameOf = studentNo => `Deneme Öğrenci ${studentNo}`

function publishedLesson() {
  const db = openDatabase()
  const { id } = createLesson(db, {
    ownerSession: OWNER, text: sample.text, levels: sample.levels, source: sample.source
  })
  publishLesson(db, { lessonId: id, ownerSession: OWNER })
  return { db, lessonId: id }
}

function open(db, lessonId, studentNo, level = 'basic') {
  return openAttempt(db, { lessonId, studentNo, name: nameOf(studentNo), level })
}

function submitAs(db, lessonId, studentNo, level, answers) {
  const { attemptId } = open(db, lessonId, studentNo, level)
  return submitAttempt(db, { attemptId, studentNo, answers })
}

const code = expected => err => err.code === expected

test('ortak deneme verisi beklenen özeti verir; çift teslim sayıyı artırmaz', () => {
  const { db, lessonId } = publishedLesson()
  const [first, second] = sample.attempts

  const a = open(db, lessonId, '1001', first.level)
  const b = open(db, lessonId, '1002', second.level)
  assert.notEqual(a.material, b.material)
  assert.deepEqual(a.questions, b.questions)

  assert.deepEqual(submitAttempt(db, { attemptId: a.attemptId, studentNo: '1001', answers: first.answers }),
    { score: 3, total: 3, support: null })
  const r2 = submitAttempt(db, { attemptId: b.attemptId, studentNo: '1002', answers: second.answers })
  assert.equal(r2.score, 2)
  assert.equal(r2.support.text, sample.serverOnly.q2.support)

  const again = submitAttempt(db, { attemptId: b.attemptId, studentNo: '1002', answers: second.answers })
  assert.deepEqual(again, r2)

  const summary = getSummary(db, { lessonId, ownerSession: OWNER })
  assert.equal(summary.completed, sample.expected.completed)
  const percents = Object.fromEntries(summary.objectives.map(o => [o.id, o.percent]))
  assert.deepEqual(percents, sample.expected.objectives)
  assert.deepEqual(summary.objectives, [
    { id: 'common', label: 'Ortak payda seçme', correct: 2, total: 2, percent: 100 },
    { id: 'equivalent', label: 'Eşdeğer kesir oluşturma', correct: 1, total: 2, percent: 50 },
    { id: 'sum', label: 'Payları toplama', correct: 2, total: 2, percent: 100 }
  ])
  assert.deepEqual(summary.recommendation, { id: 'equivalent', label: 'Eşdeğer kesir oluşturma' })
  assert.deepEqual(summary.students, [
    { studentNo: '1001', name: nameOf('1001'), level: 'basic', score: 3, total: 3 },
    { studentNo: '1002', name: nameOf('1002'), level: 'advanced', score: 2, total: 3 }
  ])
})

test('tekrar teslim farklı yanıtla gelse de ilk sonuç döner', () => {
  const { db, lessonId } = publishedLesson()
  const first = submitAs(db, lessonId, '1001', 'basic', ALL_RIGHT)
  const { attemptId } = open(db, lessonId, '1001')
  const again = submitAttempt(db, { attemptId, studentNo: '1001', answers: { q1: 0, q2: 0, q3: 1 } })
  assert.deepEqual(again, first)
  assert.equal(getSummary(db, { lessonId, ownerSession: OWNER }).completed, 1)
})

test('yenilemede aynı deneme açılır; ders ve öğrenci numarası çifti benzersizdir', () => {
  const { db, lessonId } = publishedLesson()
  const one = open(db, lessonId, '1001', 'basic')
  const two = open(db, lessonId, '1001', 'basic')
  const other = open(db, lessonId, '1001', 'advanced')
  assert.equal(two.attemptId, one.attemptId)
  assert.equal(other.attemptId, one.attemptId)
  assert.equal(other.level, 'basic')
  assert.equal(other.material, sample.levels.basic)
  assert.equal(one.result, null)
  assert.throws(() => db.prepare(
    "INSERT INTO attempts (id, lesson_id, student_no, level) VALUES ('x', ?, '1001', 'basic')"
  ).run(lessonId), /UNIQUE/)
})

test('aynı öğrenci farklı derslerde ayrı deneme açar', () => {
  const { db, lessonId } = publishedLesson()
  const second = seedSampleLesson(db, { ownerSession: OWNER })
  assert.notEqual(open(db, lessonId, '1001').attemptId, open(db, second.id, '1001').attemptId)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM students').get().n, 1)
})

test('teslimden sonra yenilemede sonuç da döner', () => {
  const { db, lessonId } = publishedLesson()
  const result = submitAs(db, lessonId, '1001', 'standard', { q1: 1, q2: 0, q3: 0 })
  assert.deepEqual(open(db, lessonId, '1001', 'standard').result, result)
})

test('öğrenci numarası ve isimle kaydedilir; isim boşluklardan arındırılır', () => {
  const { db, lessonId } = publishedLesson()
  openAttempt(db, { lessonId, studentNo: '0042', name: '  Deneme   Öğrenci  ', level: 'basic' })
  const row = db.prepare('SELECT * FROM students WHERE student_no = ?').get('0042')
  assert.equal(row.name, 'Deneme Öğrenci')
})

test('aynı numara farklı isimle gelirse reddedilir ve deneme açılmaz', () => {
  const { db, lessonId } = publishedLesson()
  open(db, lessonId, '1001')
  const second = seedSampleLesson(db, { ownerSession: OWNER })
  assert.throws(() => openAttempt(db, { lessonId: second.id, studentNo: '1001', name: 'Başka İsim', level: 'basic' }),
    code('student_mismatch'))
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attempts').get().n, 1)
  // Büyük/küçük harf ve fazla boşluk farkı aynı isim sayılır.
  assert.doesNotThrow(() => openAttempt(db, {
    lessonId: second.id, studentNo: '1001', name: ' deneme   öğrenci 1001 ', level: 'basic'
  }))
})

test('geçersiz numara veya isim reddedilir, hiçbir kayıt yapılmaz', () => {
  const { db, lessonId } = publishedLesson()
  const bad = [
    { studentNo: '', name: 'Deneme Öğrenci' },
    { studentNo: '12a4', name: 'Deneme Öğrenci' },
    { studentNo: ' 1001', name: 'Deneme Öğrenci' },
    { studentNo: '1234567890123', name: 'Deneme Öğrenci' },
    { studentNo: 1001, name: 'Deneme Öğrenci' },
    { studentNo: '1001', name: '' },
    { studentNo: '1001', name: 'A' },
    { studentNo: '1001', name: 'x'.repeat(61) },
    { studentNo: '1001' }
  ]
  for (const s of bad) {
    assert.throws(() => openAttempt(db, { lessonId, level: 'basic', ...s }), code('invalid_student'), JSON.stringify(s))
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM students').get().n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attempts').get().n, 0)
})

test('öğrenci yükünde cevap anahtarı ve sunucu alanları yoktur', () => {
  const { db, lessonId } = publishedLesson()
  const payload = open(db, lessonId, '1001')
  assert.deepEqual(Object.keys(payload).sort(), ['attemptId', 'level', 'material', 'questions', 'result'])
  assert.deepEqual(payload.questions, sample.questions)
  const json = JSON.stringify(payload)
  for (const word of ['answer', 'objective', 'support', 'serverOnly', 'correct']) {
    assert.ok(!json.includes(word), `${word} sızdı`)
  }
  for (const s of Object.values(sample.serverOnly)) assert.ok(!json.includes(s.support))
})

test('teslim sonucu yalnızca puan, toplam ve destek içerir', () => {
  const { db, lessonId } = publishedLesson()
  const result = submitAs(db, lessonId, '1001', 'basic', { q1: 0, q2: 2, q3: 0 })
  assert.deepEqual(Object.keys(result).sort(), ['score', 'support', 'total'])
  assert.ok(!JSON.stringify(result).includes('"answer"'))
})

test('üç geçerli yanıt yoksa kayıt yapılmaz', () => {
  const { db, lessonId } = publishedLesson()
  const { attemptId } = open(db, lessonId, '1001')
  for (const answers of [{ q1: 1, q2: 2 }, { q1: 1, q2: 2, q3: 9 }, null, { q1: 1, q2: 2, q3: 0, q4: 1 }]) {
    assert.throws(() => submitAttempt(db, { attemptId, studentNo: '1001', answers }), code('invalid_answers'))
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attempt_results').get().n, 0)
  assert.equal(db.prepare('SELECT submitted_at FROM attempts WHERE id = ?').get(attemptId).submitted_at, null)
  assert.equal(getSummary(db, { lessonId, ownerSession: OWNER }).completed, 0)
})

test('teslim tek işlemdir: yarıda hata olursa deneme teslim edilmemiş kalır', () => {
  const { db, lessonId } = publishedLesson()
  const { attemptId } = open(db, lessonId, '1001')
  db.exec(`CREATE TRIGGER fail_q3 BEFORE INSERT ON attempt_results
           WHEN NEW.question_id = 'q3' BEGIN SELECT RAISE(ABORT, 'deneme hatası'); END`)
  assert.throws(() => submitAttempt(db, { attemptId, studentNo: '1001', answers: ALL_RIGHT }), /deneme hatası/)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attempt_results').get().n, 0)
  assert.equal(db.prepare('SELECT submitted_at FROM attempts WHERE id = ?').get(attemptId).submitted_at, null)
  db.exec('DROP TRIGGER fail_q3')
  assert.equal(submitAttempt(db, { attemptId, studentNo: '1001', answers: ALL_RIGHT }).score, 3)
})

test('özet yalnızca teslim edilmiş denemeleri sayar ve listeler', () => {
  const { db, lessonId } = publishedLesson()
  open(db, lessonId, '2000')
  submitAs(db, lessonId, '1001', 'basic', { q1: 0, q2: 2, q3: 0 })
  const summary = getSummary(db, { lessonId, ownerSession: OWNER })
  assert.equal(summary.completed, 1)
  assert.deepEqual(summary.objectives.map(o => o.total), [1, 1, 1])
  assert.deepEqual(summary.students.map(s => s.studentNo), ['1001'])
})

test('özetteki öğrenci listesi numaraya göre sıralıdır', () => {
  const { db, lessonId } = publishedLesson()
  for (const no of ['300', '1001', '25']) submitAs(db, lessonId, no, 'basic', ALL_RIGHT)
  const list = getSummary(db, { lessonId, ownerSession: OWNER }).students.map(s => s.studentNo)
  assert.deepEqual(list, ['25', '300', '1001'])
})

test('teslim yoksa "Henüz teslim yok" gösterilir', () => {
  const { db, lessonId } = publishedLesson()
  const summary = getSummary(db, { lessonId, ownerSession: OWNER })
  assert.equal(summary.completed, 0)
  assert.equal(summary.message, 'Henüz teslim yok')
  assert.equal(summary.recommendation, null)
  assert.deepEqual(summary.students, [])
  assert.deepEqual(summary.objectives.map(o => [o.correct, o.total, o.percent]), [[0, 0, null], [0, 0, null], [0, 0, null]])
})

test('hepsi doğruysa "Tekrar gerekmiyor" gösterilir', () => {
  const { db, lessonId } = publishedLesson()
  submitAs(db, lessonId, '1001', 'basic', ALL_RIGHT)
  submitAs(db, lessonId, '1002', 'advanced', ALL_RIGHT)
  const summary = getSummary(db, { lessonId, ownerSession: OWNER })
  assert.equal(summary.message, 'Tekrar gerekmiyor')
  assert.equal(summary.recommendation, null)
})

test('eşitlikte tekrar önerisi ders sırasındaki ilk kazanımdır', () => {
  const { db, lessonId } = publishedLesson()
  submitAs(db, lessonId, '1001', 'basic', { q1: 1, q2: 0, q3: 1 })
  const summary = getSummary(db, { lessonId, ownerSession: OWNER })
  assert.deepEqual(summary.recommendation, { id: 'equivalent', label: 'Eşdeğer kesir oluşturma' })
  assert.equal(summary.message, 'Tekrar önerisi: Eşdeğer kesir oluşturma')
})

test('yüzdeler tam sayıya yuvarlanır', () => {
  const { db, lessonId } = publishedLesson()
  submitAs(db, lessonId, '1001', 'basic', ALL_RIGHT)
  submitAs(db, lessonId, '1002', 'basic', ALL_RIGHT)
  submitAs(db, lessonId, '1003', 'basic', { q1: 0, q2: 2, q3: 0 })
  const common = getSummary(db, { lessonId, ownerSession: OWNER }).objectives[0]
  assert.deepEqual([common.correct, common.total, common.percent], [2, 3, 67])
})

test('özet yalnızca ders sahibine açılır; deneme yalnızca kendi numarasıyla teslim edilir', () => {
  const { db, lessonId } = publishedLesson()
  assert.throws(() => getSummary(db, { lessonId, ownerSession: 'baska-oturum' }), code('forbidden'))
  const { attemptId } = open(db, lessonId, '1001')
  assert.throws(() => submitAttempt(db, { attemptId, studentNo: '1002', answers: ALL_RIGHT }), code('forbidden'))
  assert.throws(() => submitAttempt(db, { attemptId: 'yok', studentNo: '1001', answers: ALL_RIGHT }), code('not_found'))
})

test('yayımlanmamış ders açılmaz; geçersiz düzey reddedilir', () => {
  const db = openDatabase()
  const { id } = createLesson(db, { ownerSession: OWNER, text: sample.text, levels: sample.levels })
  assert.throws(() => open(db, id, '1001'), code('not_published'))
  publishLesson(db, { lessonId: id, ownerSession: OWNER })
  assert.throws(() => open(db, id, '1001', 'expert'), code('invalid_level'))
  assert.throws(() => open(db, 'yok', '1001'), code('not_found'))
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM students').get().n, 0)
})

test('eksik düzey veya boş içerik yayımlanamaz; yalnızca sahibi yayımlar', () => {
  const db = openDatabase()
  const { id } = createLesson(db, {
    ownerSession: OWNER, text: sample.text, levels: { ...sample.levels, advanced: '   ' }
  })
  assert.throws(() => publishLesson(db, { lessonId: id, ownerSession: OWNER }), code('incomplete_levels'))
  const ok = createLesson(db, { ownerSession: OWNER, text: sample.text, levels: sample.levels })
  assert.throws(() => publishLesson(db, { lessonId: ok.id, ownerSession: 'baskasi' }), code('forbidden'))
  assert.deepEqual(publishLesson(db, { lessonId: ok.id, ownerSession: OWNER }),
    { id: ok.id, levels: ['basic', 'standard', 'advanced'] })
  assert.throws(() => createLesson(db, { ownerSession: OWNER, text: '  ', levels: sample.levels }), code('invalid_lesson'))
})

test('hazır örnek ders etiketli ve yayımlanmış olarak yüklenir', () => {
  const db = openDatabase()
  const lesson = seedSampleLesson(db, { ownerSession: OWNER })
  assert.equal(lesson.source, 'sample')
  assert.deepEqual(lesson.levels, sample.levels)
  const row = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lesson.id)
  assert.equal(row.status, 'published')
  assert.equal(row.approved_text, sample.text)
  assert.equal(row.owner_session, OWNER)
  const stored = JSON.stringify(row)
  for (const word of ['answer', 'serverOnly', 'attempts', 'expected']) assert.ok(!stored.includes(word), `${word} derse yazıldı`)
})

test('hazır örnek dersle model olmadan teslim yapılır ve özet beklenen sonucu verir', () => {
  const db = openDatabase()
  const { id: lessonId } = seedSampleLesson(db, { ownerSession: OWNER })
  const [first, second] = sample.attempts
  submitAs(db, lessonId, '1001', first.level, first.answers)
  submitAs(db, lessonId, '1002', second.level, second.answers)
  submitAs(db, lessonId, '1002', second.level, second.answers)
  const summary = getSummary(db, { lessonId, ownerSession: OWNER })
  assert.equal(summary.completed, sample.expected.completed)
  assert.deepEqual(Object.fromEntries(summary.objectives.map(o => [o.id, o.percent])), sample.expected.objectives)
})

test('hazır örnek her çağrıda yeni bir ders açar', () => {
  const db = openDatabase()
  const one = seedSampleLesson(db, { ownerSession: OWNER })
  const two = seedSampleLesson(db, { ownerSession: OWNER })
  assert.notEqual(one.id, two.id)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lessons WHERE status = 'published'").get().n, 2)
})

test('hazır örnek öğretmen oturumu olmadan yüklenmez', () => {
  const db = openDatabase()
  assert.throws(() => seedSampleLesson(db, { ownerSession: '' }), code('invalid_lesson'))
  assert.throws(() => seedSampleLesson(db, {}), code('invalid_lesson'))
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM lessons').get().n, 0)
})
