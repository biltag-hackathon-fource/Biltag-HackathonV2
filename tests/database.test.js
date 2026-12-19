import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openDatabase } from '../database/store.js'
import { seedSampleLesson } from '../database/seed.js'
import {
  createLesson, publishLesson, openAttempt, submitAttempt, getSummary,
  listLessons, getLesson, getStudentDetails, getStudentDetail, updateLesson, getPublicLesson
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

test('sayı olarak gelen öğrenci numarası metne çevrilir ve aynı öğrenci sayılır', () => {
  const { db, lessonId } = publishedLesson()
  const asNumber = openAttempt(db, { lessonId, studentNo: 1001, name: nameOf('1001'), level: 'basic' })
  const asText = open(db, lessonId, '1001')
  assert.equal(asNumber.attemptId, asText.attemptId)
  assert.equal(db.prepare('SELECT student_no FROM students').get().student_no, '1001')
  assert.equal(submitAttempt(db, { attemptId: asNumber.attemptId, studentNo: 1001, answers: ALL_RIGHT }).score, 3)
  assert.equal(submitAttempt(db, { attemptId: asNumber.attemptId, studentNo: '1001', answers: ALL_RIGHT }).score, 3)
  assert.equal(getStudentDetail(db, { lessonId, studentNo: 1001, ownerSession: OWNER }).studentNo, '1001')
  assert.throws(() => submitAttempt(db, { attemptId: asNumber.attemptId, studentNo: 1002, answers: ALL_RIGHT }), code('forbidden'))
})

test('geçersiz numara veya isim reddedilir, hiçbir kayıt yapılmaz', () => {
  const { db, lessonId } = publishedLesson()
  const bad = [
    { studentNo: '', name: 'Deneme Öğrenci' },
    { studentNo: '12a4', name: 'Deneme Öğrenci' },
    { studentNo: ' 1001', name: 'Deneme Öğrenci' },
    { studentNo: '1234567890123', name: 'Deneme Öğrenci' },
    { studentNo: -5, name: 'Deneme Öğrenci' },
    { studentNo: 10.5, name: 'Deneme Öğrenci' },
    { studentNo: NaN, name: 'Deneme Öğrenci' },
    { studentNo: 1234567890123, name: 'Deneme Öğrenci' },
    { studentNo: true, name: 'Deneme Öğrenci' },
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

// --- Öğretmen paneli sorguları ---
const leakFree = (...values) => {
  const json = JSON.stringify(values)
  for (const word of ['answer', 'serverOnly', 'owner_session']) assert.ok(!json.includes(word), `${word} sızdı`)
}

test('listLessons boş veya geçersiz oturumda forbidden verir', () => {
  const db = openDatabase()
  for (const ownerSession of ['', '   ', undefined, null, 5])
    assert.throws(() => listLessons(db, { ownerSession }), code('forbidden'))
})

test('listLessons yalnızca kendi derslerini yeniden eskiye sıralı döner', () => {
  const db = openDatabase()
  const make = (ownerSession, text) => createLesson(db, { ownerSession, text, levels: sample.levels }).id
  const a = make(OWNER, 'Birinci')
  const b = make(OWNER, 'İkinci')
  const c = make(OWNER, 'Üçüncü')
  make('baska-ogretmen', 'Başkasının')
  db.prepare("UPDATE lessons SET created_at = '2026-01-01T00:00:00.000Z' WHERE id IN (?, ?)").run(a, b)
  db.prepare("UPDATE lessons SET created_at = '2026-02-01T00:00:00.000Z' WHERE id = ?").run(c)
  const list = listLessons(db, { ownerSession: OWNER })
  assert.deepEqual(list.map(l => l.id), [c, b, a])
  assert.deepEqual(Object.keys(list[0]).sort(),
    ['completed', 'createdAt', 'id', 'publishedAt', 'source', 'status', 'text', 'title'])
  assert.deepEqual(listLessons(db, { ownerSession: 'bos-oturum' }), [])
  leakFree(list)
})

test('listLessons başlığı ilk dolu satırdır ve 80 karakteri aşınca kırpılır', () => {
  const db = openDatabase()
  const make = text => createLesson(db, { ownerSession: OWNER, text, levels: sample.levels }).id
  const multi = make('\n  \n   İlk dolu satır  \nİkinci satır')
  const exact = make('x'.repeat(80))
  const long = make('y'.repeat(81))
  const byId = Object.fromEntries(listLessons(db, { ownerSession: OWNER }).map(l => [l.id, l]))
  assert.equal(byId[multi].title, 'İlk dolu satır')
  assert.equal(byId[multi].text, '\n  \n   İlk dolu satır  \nİkinci satır')
  assert.equal(byId[exact].title, 'x'.repeat(80))
  assert.equal(byId[long].title, `${'y'.repeat(79)}\u2026`)
})

test('listLessons completed yalnızca teslim edilmiş denemeleri sayar', () => {
  const { db, lessonId } = publishedLesson()
  open(db, lessonId, '2000')
  submitAs(db, lessonId, '1001', 'basic', ALL_RIGHT)
  submitAs(db, lessonId, '1002', 'basic', ALL_RIGHT)
  const [lesson] = listLessons(db, { ownerSession: OWNER })
  assert.equal(lesson.completed, 2)
  assert.equal(lesson.status, 'published')
  assert.equal(typeof lesson.publishedAt, 'string')
})

test('getLesson tüm alanları döner ve sahibi dışında reddeder', () => {
  const { db, lessonId } = publishedLesson()
  submitAs(db, lessonId, '1001', 'basic', ALL_RIGHT)
  open(db, lessonId, '1002')
  const row = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId)
  const lesson = getLesson(db, { lessonId, ownerSession: OWNER })
  assert.deepEqual(lesson, {
    id: lessonId,
    text: sample.text,
    levels: sample.levels,
    source: sample.source,
    status: 'published',
    createdAt: row.created_at,
    publishedAt: row.published_at,
    completed: 1
  })
  leakFree(lesson)
  assert.throws(() => getLesson(db, { lessonId: 'yok', ownerSession: OWNER }), code('not_found'))
  for (const ownerSession of ['baska-oturum', '', undefined])
    assert.throws(() => getLesson(db, { lessonId, ownerSession }), code('forbidden'))
})

test('getStudentDetails ve getStudentDetail yalnızca teslim edilenleri, numaraya göre sıralı verir', () => {
  const { db, lessonId } = publishedLesson()
  for (const no of ['300', '1001', '25']) submitAs(db, lessonId, no, 'basic', ALL_RIGHT)
  open(db, lessonId, '2000')
  const details = getStudentDetails(db, { lessonId, ownerSession: OWNER })
  assert.equal(details.lessonId, lessonId)
  assert.equal(details.completed, 3)
  assert.deepEqual(details.students.map(s => s.studentNo), ['25', '300', '1001'])
  assert.throws(() => getStudentDetail(db, { lessonId, studentNo: '2000', ownerSession: OWNER }), code('not_found'))
  assert.throws(() => getStudentDetail(db, { lessonId, studentNo: '9999', ownerSession: OWNER }), code('not_found'))
  const empty = publishedLesson()
  assert.deepEqual(getStudentDetails(empty.db, { lessonId: empty.lessonId, ownerSession: OWNER }),
    { lessonId: empty.lessonId, completed: 0, students: [] })
})

test('StudentDetail yapısı: tam puan ve hatalı öğrenci', () => {
  const { db, lessonId } = publishedLesson()
  submitAs(db, lessonId, '1001', 'basic', ALL_RIGHT)
  submitAs(db, lessonId, '1002', 'advanced', { q1: 1, q2: 0, q3: 0 })
  const full = getStudentDetail(db, { lessonId, studentNo: '1001', ownerSession: OWNER })
  const submitted = id => db.prepare('SELECT submitted_at FROM attempts WHERE student_no = ?').get(id).submitted_at
  assert.equal(full.name, nameOf('1001'))
  assert.equal(full.level, 'basic')
  assert.deepEqual([full.score, full.total], [3, 3])
  assert.equal(full.submittedAt, submitted('1001'))
  assert.deepEqual(full.missingObjectives, [])
  assert.equal(full.support, null)
  assert.deepEqual(full.questions.map(q => q.correct), [true, true, true])

  const wrong = getStudentDetail(db, { lessonId, studentNo: '1002', ownerSession: OWNER })
  assert.deepEqual(Object.keys(wrong).sort(),
    ['level', 'missingObjectives', 'name', 'questions', 'score', 'studentNo', 'submittedAt', 'support', 'total'])
  assert.deepEqual([wrong.studentNo, wrong.level, wrong.score, wrong.total], ['1002', 'advanced', 2, 3])
  assert.equal(wrong.submittedAt, submitted('1002'))
  assert.deepEqual(wrong.questions.map(q => q.questionId), sample.questions.map(q => q.id))
  assert.deepEqual(wrong.questions[0], {
    questionId: 'q1',
    text: sample.questions[0].text,
    selectedIndex: 1,
    selectedChoice: sample.questions[0].choices[1],
    objective: { id: 'common', label: 'Ortak payda seçme' },
    correct: true
  })
  assert.deepEqual(wrong.questions[1], {
    questionId: 'q2',
    text: sample.questions[1].text,
    selectedIndex: 0,
    selectedChoice: sample.questions[1].choices[0],
    objective: { id: 'equivalent', label: 'Eşdeğer kesir oluşturma' },
    correct: false
  })
  assert.deepEqual(wrong.missingObjectives, [{ id: 'equivalent', label: 'Eşdeğer kesir oluşturma' }])
  assert.deepEqual(wrong.support, { questionId: 'q2', text: sample.serverOnly.q2.support })

  const all = getStudentDetails(db, { lessonId, ownerSession: OWNER })
  assert.deepEqual(all.students, [full, wrong])
})

test('öğrenci detayı yetki ve doğrulama kontrolleri', () => {
  const { db, lessonId } = publishedLesson()
  submitAs(db, lessonId, '1001', 'basic', ALL_RIGHT)
  for (const fn of [getStudentDetails, getStudentDetail]) {
    const args = { studentNo: '1001' }
    assert.throws(() => fn(db, { ...args, lessonId: 'yok', ownerSession: OWNER }), code('not_found'))
    for (const ownerSession of ['baska-oturum', '', undefined])
      assert.throws(() => fn(db, { ...args, lessonId, ownerSession }), code('forbidden'))
  }
  for (const studentNo of ['', '12a4', ' 1001', '1234567890123', -1001, 10.5, undefined])
    assert.throws(() => getStudentDetail(db, { lessonId, studentNo, ownerSession: OWNER }), code('invalid_student'))
  assert.throws(() => getStudentDetail(db, { lessonId, studentNo: '777', ownerSession: OWNER }), code('not_found'))
})

test('öğretmen sorguları cevap anahtarı, serverOnly ve oturum bilgisi sızdırmaz', () => {
  const { db, lessonId } = publishedLesson()
  submitAs(db, lessonId, '1001', 'basic', ALL_RIGHT)
  submitAs(db, lessonId, '1002', 'advanced', { q1: 0, q2: 0, q3: 1 })
  leakFree(
    listLessons(db, { ownerSession: OWNER }),
    getLesson(db, { lessonId, ownerSession: OWNER }),
    getStudentDetails(db, { lessonId, ownerSession: OWNER }),
    getStudentDetail(db, { lessonId, studentNo: '1002', ownerSession: OWNER })
  )
})

// --- updateLesson / getPublicLesson ---

function draftLesson() {
  const db = openDatabase()
  const { id } = createLesson(db, {
    ownerSession: OWNER,
    text: 'Başlık satırı\nİkinci gizli satır',
    levels: { basic: 'b1', standard: 's1', advanced: 'a1' },
    source: 'manual'
  })
  return { db, lessonId: id }
}

test('updateLesson: taslakta yalnızca metin güncellenir, düzeyler korunur', () => {
  const { db, lessonId } = draftLesson()
  const res = updateLesson(db, { lessonId, ownerSession: OWNER, text: 'Yeni metin' })
  assert.deepEqual(res, {
    id: lessonId, text: 'Yeni metin',
    levels: { basic: 'b1', standard: 's1', advanced: 'a1' },
    source: 'manual', status: 'draft'
  })
  assert.equal('owner_session' in res, false)
  const saved = getLesson(db, { lessonId, ownerSession: OWNER })
  assert.equal(saved.text, 'Yeni metin')
  assert.deepEqual(saved.levels, { basic: 'b1', standard: 's1', advanced: 'a1' })
})

test('updateLesson: kısmi ve tam düzey güncellemesi kalıcıdır', () => {
  const { db, lessonId } = draftLesson()
  const partial = updateLesson(db, { lessonId, ownerSession: OWNER, levels: { basic: 'b2' } })
  assert.deepEqual(partial.levels, { basic: 'b2', standard: 's1', advanced: 'a1' })
  assert.equal(partial.text, 'Başlık satırı\nİkinci gizli satır')
  assert.deepEqual(getLesson(db, { lessonId, ownerSession: OWNER }).levels, partial.levels)

  const full = updateLesson(db, {
    lessonId, ownerSession: OWNER, text: 'T3',
    levels: { basic: 'b3', standard: 's3', advanced: 'a3' }
  })
  assert.deepEqual(full.levels, { basic: 'b3', standard: 's3', advanced: 'a3' })
  const saved = getLesson(db, { lessonId, ownerSession: OWNER })
  assert.equal(saved.text, 'T3')
  assert.deepEqual(saved.levels, full.levels)
  assert.equal(saved.status, 'draft')
  assert.equal(saved.source, 'manual')
})

test('updateLesson: olmayan ders, başka/boş oturum ve yayımlanmış ders reddedilir', () => {
  const { db, lessonId } = draftLesson()
  assert.throws(() => updateLesson(db, { lessonId: 'yok', ownerSession: OWNER, text: 'x' }), code('not_found'))
  assert.throws(() => updateLesson(db, { lessonId, ownerSession: 'baska', text: 'x' }), code('forbidden'))
  assert.throws(() => updateLesson(db, { lessonId, ownerSession: '', text: 'x' }), code('forbidden'))
  assert.throws(() => updateLesson(db, { lessonId, ownerSession: undefined, text: 'x' }), code('forbidden'))
  const { db: pdb, lessonId: pid } = publishedLesson()
  assert.throws(() => updateLesson(pdb, { lessonId: pid, ownerSession: OWNER, text: 'x' }), code('already_published'))
  assert.equal(getLesson(pdb, { lessonId: pid, ownerSession: OWNER }).text, sample.text)
})

test('updateLesson: geçersiz girdiler invalid_lesson verir ve ders değişmez', () => {
  const { db, lessonId } = draftLesson()
  const before = getLesson(db, { lessonId, ownerSession: OWNER })
  const bad = [
    {},
    { text: '' }, { text: '   \n ' }, { text: 123 }, { text: null },
    { levels: null }, { levels: [] }, { levels: {} }, { levels: 'x' },
    { levels: { basic: 123 } }, { levels: { basic: 'ok', standard: 5 } },
    { levels: { foo: 'x' } }
  ]
  for (const input of bad)
    assert.throws(() => updateLesson(db, { lessonId, ownerSession: OWNER, ...input }), code('invalid_lesson'))
  assert.deepEqual(getLesson(db, { lessonId, ownerSession: OWNER }), before)
})

test('getPublicLesson: taslak ve yayımlanmış derste yalnızca id, title, status döner', () => {
  const { db, lessonId } = draftLesson()
  const draft = getPublicLesson(db, { lessonId })
  assert.deepEqual(Object.keys(draft).sort(), ['id', 'status', 'title'])
  assert.deepEqual(draft, { id: lessonId, title: 'Başlık satırı', status: 'draft' })
  publishLesson(db, { lessonId, ownerSession: OWNER })
  const pub = getPublicLesson(db, { lessonId })
  assert.deepEqual(Object.keys(pub).sort(), ['id', 'status', 'title'])
  assert.equal(pub.status, 'published')
})

test('getPublicLesson: olmayan veya geçersiz kimlik not_found verir', () => {
  const { db } = draftLesson()
  for (const lessonId of ['yok', '', '   ', undefined, null, 42])
    assert.throws(() => getPublicLesson(db, { lessonId }), code('not_found'))
})

test('getPublicLesson: gizli alan, tam metin, düzey ve öğrenci verisi sızmaz', () => {
  const { db, lessonId } = publishedLesson()
  open(db, lessonId, '101')
  const json = JSON.stringify(getPublicLesson(db, { lessonId }))
  for (const needle of ['levels', 'approved_text', 'owner_session', OWNER, 'source', 'answer', 'serverOnly', '101', nameOf('101')])
    assert.equal(json.includes(needle), false, needle)
  const { db: d2, lessonId: id2 } = draftLesson()
  assert.equal(JSON.stringify(getPublicLesson(d2, { lessonId: id2 })).includes('İkinci gizli satır'), false)
})
