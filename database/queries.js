// Ders, deneme ve sınıf özeti sorguları. Hatalar `code` alanıyla fırlatılır;
// HTTP durum koduna çevirmek yol katmanının işidir.
import { randomUUID } from 'node:crypto'
import { transaction } from './store.js'
import { assess, objectives, publicQuestions } from '../core/assessment.js'

export const LEVELS = Object.freeze(['basic', 'standard', 'advanced'])

export class TahtaDataError extends Error {
  constructor(code) {
    super(code)
    this.name = 'TahtaDataError'
    this.code = code
  }
}

const fail = code => { throw new TahtaDataError(code) }
const filled = value => typeof value === 'string' && value.trim().length > 0

function findLesson(db, lessonId) {
  return db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId) ?? fail('not_found')
}

// Öğrenciye dönen sonuç: puan, toplam, ilk yanlış adımın desteği.
function studentResult(answersJson) {
  const { score, total, support } = assess(JSON.parse(answersJson))
  return { score, total, support }
}

export function createLesson(db, { ownerSession, text, levels, source = null }) {
  if (!filled(ownerSession) || !filled(text) || levels === null || typeof levels !== 'object')
    fail('invalid_lesson')
  const id = randomUUID()
  const kept = Object.fromEntries(LEVELS.map(l => [l, typeof levels[l] === 'string' ? levels[l] : '']))
  db.prepare(
    'INSERT INTO lessons (id, owner_session, approved_text, levels_json, source) VALUES (?, ?, ?, ?, ?)'
  ).run(id, ownerSession, text, JSON.stringify(kept), source)
  return { id, levels: kept, source }
}

// Yalnızca sahibi yayımlar; üç düzeyin de dolu olması gerekir. Tekrar çağrılırsa aynı sonucu verir.
export function publishLesson(db, { lessonId, ownerSession }) {
  const lesson = findLesson(db, lessonId)
  if (lesson.owner_session !== ownerSession) fail('forbidden')
  const levels = JSON.parse(lesson.levels_json)
  if (!LEVELS.every(l => filled(levels[l]))) fail('incomplete_levels')
  if (lesson.status !== 'published') {
    db.prepare(
      "UPDATE lessons SET status = 'published', published_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
    ).run(lessonId)
  }
  return { id: lessonId, levels: [...LEVELS] }
}

// Öğrenci numarası yalnızca rakam (1–12 hane); isim (ad soyad) 2–60 karakter.
// Numara sayı olarak da gelebilir (JSON'da 1001); metne çevrilir. Sayıda baştaki sıfırlar kaybolur.
const STUDENT_NO = /^[0-9]{1,12}$/

// Geçerliyse metin olarak numarayı, değilse null döner.
function normalizeStudentNo(studentNo) {
  const text = Number.isSafeInteger(studentNo) && studentNo >= 0 ? String(studentNo) : studentNo
  return typeof text === 'string' && STUDENT_NO.test(text) ? text : null
}

function checkStudentNo(studentNo) {
  return normalizeStudentNo(studentNo) ?? fail('invalid_student')
}

function cleanName(name) {
  if (typeof name !== 'string') fail('invalid_student')
  const cleaned = name.trim().replace(/\s+/g, ' ')
  if (cleaned.length < 2 || cleaned.length > 60) fail('invalid_student')
  return cleaned
}

const sameName = (a, b) => a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr')

// Numara ilk kez geliyorsa öğrenciyi isimle kaydeder; kayıtlıysa isim eşleşmelidir.
function ensureStudent(db, studentNo, name) {
  const existing = db.prepare('SELECT name FROM students WHERE student_no = ?').get(studentNo)
  if (!existing) {
    db.prepare('INSERT INTO students (student_no, name) VALUES (?, ?)').run(studentNo, name)
  } else if (!sameName(existing.name, name)) {
    fail('student_mismatch')
  }
}

// Ders ve öğrenci numarası çifti için tek deneme: yoksa açar, varsa aynısını (ilk düzeyiyle) döner.
export function openAttempt(db, { lessonId, studentNo: rawStudentNo, name, level }) {
  if (!LEVELS.includes(level)) fail('invalid_level')
  const studentNo = checkStudentNo(rawStudentNo)
  const cleanedName = cleanName(name)
  const lesson = findLesson(db, lessonId)
  if (lesson.status !== 'published') fail('not_published')
  const attempt = transaction(db, () => {
    ensureStudent(db, studentNo, cleanedName)
    db.prepare(
      'INSERT INTO attempts (id, lesson_id, student_no, level) VALUES (?, ?, ?, ?) ON CONFLICT (lesson_id, student_no) DO NOTHING'
    ).run(randomUUID(), lessonId, studentNo, level)
    return db.prepare(
      'SELECT id, level, answers_json, submitted_at FROM attempts WHERE lesson_id = ? AND student_no = ?'
    ).get(lessonId, studentNo)
  })
  return {
    attemptId: attempt.id,
    level: attempt.level,
    material: JSON.parse(lesson.levels_json)[attempt.level],
    questions: publicQuestions(),
    result: attempt.submitted_at ? studentResult(attempt.answers_json) : null
  }
}

// Teslim tek işlemde yazılır. Zaten teslim edildiyse mevcut sonuç döner, hiçbir şey yazılmaz.
export function submitAttempt(db, { attemptId, studentNo, answers }) {
  return transaction(db, () => {
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) ?? fail('not_found')
    if (attempt.student_no !== normalizeStudentNo(studentNo)) fail('forbidden')
    if (attempt.submitted_at) return studentResult(attempt.answers_json)

    let graded
    try { graded = assess(answers) } catch { fail('invalid_answers') }

    const normalized = Object.fromEntries(graded.results.map(r => [r.questionId, answers[r.questionId]]))
    db.prepare(
      "UPDATE attempts SET answers_json = ?, score = ?, total = ?, submitted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
    ).run(JSON.stringify(normalized), graded.score, graded.total, attemptId)
    const insert = db.prepare(
      'INSERT INTO attempt_results (attempt_id, question_id, objective, correct) VALUES (?, ?, ?, ?)'
    )
    for (const r of graded.results) insert.run(attemptId, r.questionId, r.objective, r.correct ? 1 : 0)
    return { score: graded.score, total: graded.total, support: graded.support }
  })
}

// Sınıf özeti: yalnızca teslim edilmiş denemeler ve teslim eden öğrenciler. Tekrar önerisi en düşük oranlı kazanım,
// eşitlikte ders sırasındaki ilk kazanım.
export function getSummary(db, { lessonId, ownerSession }) {
  const lesson = findLesson(db, lessonId)
  if (lesson.owner_session !== ownerSession) fail('forbidden')

  const { completed } = db.prepare(
    'SELECT COUNT(*) AS completed FROM attempts WHERE lesson_id = ? AND submitted_at IS NOT NULL'
  ).get(lessonId)
  const rows = db.prepare(`
    SELECT r.objective, SUM(r.correct) AS correct, COUNT(*) AS total
    FROM attempt_results r JOIN attempts a ON a.id = r.attempt_id
    WHERE a.lesson_id = ? AND a.submitted_at IS NOT NULL
    GROUP BY r.objective`).all(lessonId)
  const byId = new Map(rows.map(r => [r.objective, r]))

  const list = objectives().map(({ id, label }) => {
    const correct = Number(byId.get(id)?.correct ?? 0)
    const total = Number(byId.get(id)?.total ?? 0)
    return { id, label, correct, total, percent: total ? Math.round((correct * 100) / total) : null }
  })

  // Teslim eden öğrenciler, numaraya göre (sayısal) sıralı.
  const students = db.prepare(`
    SELECT a.student_no AS studentNo, s.name, a.level, a.score, a.total
    FROM attempts a JOIN students s ON s.student_no = a.student_no
    WHERE a.lesson_id = ? AND a.submitted_at IS NOT NULL
    ORDER BY CAST(a.student_no AS INTEGER), a.student_no`).all(lessonId)
    .map(s => ({ ...s }))

  if (completed === 0)
    return { completed, objectives: list, students, recommendation: null, message: 'Henüz teslim yok' }

  let lowest = null
  for (const o of list) {
    if (o.correct < o.total && (!lowest || o.correct * lowest.total < lowest.correct * o.total)) lowest = o
  }
  if (!lowest)
    return { completed, objectives: list, students, recommendation: null, message: 'Tekrar gerekmiyor' }
  return {
    completed,
    objectives: list,
    students,
    recommendation: { id: lowest.id, label: lowest.label },
    message: `Tekrar önerisi: ${lowest.label}`
  }
}

// --- Öğretmen paneli sorguları ---

function ownLesson(db, lessonId, ownerSession) {
  const lesson = findLesson(db, lessonId)
  if (!filled(ownerSession) || lesson.owner_session !== ownerSession) fail('forbidden')
  return lesson
}

function lessonTitle(text) {
  const line = text.split(/\r?\n/).map(l => l.trim()).find(l => l.length > 0) ?? ''
  return line.length > 80 ? `${line.slice(0, 79)}\u2026` : line
}

const COMPLETED_SQL =
  'SELECT COUNT(*) AS n FROM attempts WHERE lesson_id = ? AND submitted_at IS NOT NULL'

export function listLessons(db, { ownerSession }) {
  if (!filled(ownerSession)) fail('forbidden')
  const rows = db.prepare(`
    SELECT l.id, l.approved_text, l.source, l.status, l.created_at, l.published_at,
      (SELECT COUNT(*) FROM attempts a WHERE a.lesson_id = l.id AND a.submitted_at IS NOT NULL) AS completed
    FROM lessons l WHERE l.owner_session = ?
    ORDER BY l.created_at DESC, l.rowid DESC`).all(ownerSession)
  return rows.map(r => ({
    id: r.id,
    title: lessonTitle(r.approved_text),
    text: r.approved_text,
    source: r.source,
    status: r.status,
    createdAt: r.created_at,
    publishedAt: r.published_at,
    completed: Number(r.completed)
  }))
}

export function getLesson(db, { lessonId, ownerSession }) {
  const lesson = ownLesson(db, lessonId, ownerSession)
  return {
    id: lesson.id,
    text: lesson.approved_text,
    levels: JSON.parse(lesson.levels_json),
    source: lesson.source,
    status: lesson.status,
    createdAt: lesson.created_at,
    publishedAt: lesson.published_at,
    completed: Number(db.prepare(COMPLETED_SQL).get(lessonId).n)
  }
}

function buildStudentDetail(row, resultRows) {
  const answers = JSON.parse(row.answers_json)
  const byQuestion = new Map(resultRows.map(r => [r.question_id, r]))
  const labels = new Map(objectives().map(o => [o.id, o.label]))
  const questions = publicQuestions().map(q => {
    const result = byQuestion.get(q.id)
    const selectedIndex = answers[q.id]
    return {
      questionId: q.id,
      text: q.text,
      selectedIndex,
      selectedChoice: q.choices[selectedIndex],
      objective: { id: result.objective, label: labels.get(result.objective) },
      correct: Boolean(result.correct)
    }
  })
  const wrong = new Set(questions.filter(q => !q.correct).map(q => q.objective.id))
  return {
    studentNo: row.student_no,
    name: row.name,
    level: row.level,
    score: row.score,
    total: row.total,
    submittedAt: row.submitted_at,
    questions,
    missingObjectives: objectives().filter(o => wrong.has(o.id)),
    support: assess(answers).support
  }
}

const DETAIL_SELECT = `
  SELECT a.id, a.student_no, s.name, a.level, a.score, a.total, a.submitted_at, a.answers_json
  FROM attempts a JOIN students s ON s.student_no = a.student_no
  WHERE a.lesson_id = ? AND a.submitted_at IS NOT NULL`

function detailsFor(db, rows) {
  const results = db.prepare(
    'SELECT question_id, objective, correct FROM attempt_results WHERE attempt_id = ?'
  )
  return rows.map(row => buildStudentDetail(row, results.all(row.id)))
}

export function getStudentDetails(db, { lessonId, ownerSession }) {
  ownLesson(db, lessonId, ownerSession)
  const rows = db.prepare(`${DETAIL_SELECT} ORDER BY CAST(a.student_no AS INTEGER), a.student_no`).all(lessonId)
  const students = detailsFor(db, rows)
  return { lessonId, completed: students.length, students }
}

export function getStudentDetail(db, { lessonId, studentNo, ownerSession }) {
  ownLesson(db, lessonId, ownerSession)
  const no = checkStudentNo(studentNo)
  const row = db.prepare(`${DETAIL_SELECT} AND a.student_no = ?`).get(lessonId, no) ?? fail('not_found')
  return detailsFor(db, [row])[0]
}

// Yalnızca taslak ders, yalnızca sahibi tarafından güncellenir; verilmeyen alanlar korunur.
export function updateLesson(db, { lessonId, ownerSession, text, levels, source }) {
  const lesson = ownLesson(db, lessonId, ownerSession)
  if (lesson.status !== 'draft') fail('already_published')
  if (text === undefined && levels === undefined) fail('invalid_lesson')
  if (text !== undefined && !filled(text)) fail('invalid_lesson')
  if (levels !== undefined) {
    if (levels === null || typeof levels !== 'object' || Array.isArray(levels)) fail('invalid_lesson')
    if (!LEVELS.some(l => levels[l] !== undefined)) fail('invalid_lesson')
    if (LEVELS.some(l => levels[l] !== undefined && typeof levels[l] !== 'string')) fail('invalid_lesson')
  }
  if (source !== undefined && typeof source !== 'string' && source !== null) fail('invalid_lesson')
  const nextSource = source !== undefined ? source : lesson.source
  const current = JSON.parse(lesson.levels_json)
  const nextText = text !== undefined ? text : lesson.approved_text
  const nextLevels = Object.fromEntries(
    LEVELS.map(l => [l, levels !== undefined && levels[l] !== undefined ? levels[l] : current[l]])
  )
  db.prepare('UPDATE lessons SET approved_text = ?, levels_json = ?, source = ? WHERE id = ?')
    .run(nextText, JSON.stringify(nextLevels), nextSource, lesson.id)
  return { id: lesson.id, text: nextText, levels: nextLevels, source: nextSource, status: lesson.status }
}

// Herkese açık hafif sorgu: yalnızca kimlik, başlık ve durum.
export function getPublicLesson(db, { lessonId }) {
  if (!filled(lessonId)) fail('not_found')
  const lesson = findLesson(db, lessonId)
  return { id: lesson.id, title: lessonTitle(lesson.approved_text), status: lesson.status }
}

// Çevrimdışı çözülen soru paketlerinin sonucu. Cevap anahtarı cihazdadır; sunucuya yalnızca
// puan ve yanlış soruların metni gelir. Aynı clientId tekrar gelirse yeni kayıt açılmaz.
const MAX_OFFLINE_QUESTIONS = 50
const MAX_OFFLINE_ROWS = 500
const textOf = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export function saveOfflineResult(db, body) {
  if (body === null || typeof body !== 'object') fail('invalid_result')
  const clientId = textOf(body.clientId, 64)
  const packetId = textOf(body.packetId, 80)
  const studentNo = normalizeStudentNo(body.studentNo)
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : ''
  const { score, total } = body
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clientId) || !packetId || !studentNo || name.length < 2 || name.length > 60)
    fail('invalid_result')
  if (!Number.isInteger(score) || !Number.isInteger(total) || total < 1 || total > MAX_OFFLINE_QUESTIONS || score < 0 || score > total)
    fail('invalid_result')
  const completedAt = new Date(body.completedAt)
  if (Number.isNaN(completedAt.getTime())) fail('invalid_result')
  if (!Array.isArray(body.wrong) || body.wrong.length > total - score) fail('invalid_result')
  const wrong = body.wrong.map(item => {
    const question = textOf(item?.question, 500)
    if (!question) fail('invalid_result')
    return {
      question,
      chosen: textOf(item.chosen, 200),
      correct: textOf(item.correct, 200),
      note: textOf(item.note, 600)
    }
  })
  const info = db.prepare(
    `INSERT OR IGNORE INTO offline_results
       (client_id, packet_id, student_no, student_name, score, total, wrong_json, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(clientId, packetId, studentNo, name, score, total, JSON.stringify(wrong), completedAt.toISOString())
  // Bu uç herkese açık olduğundan tablo sınırsız büyümesin: en yeni kayıtlar kalır.
  db.prepare(
    `DELETE FROM offline_results WHERE client_id NOT IN
       (SELECT client_id FROM offline_results ORDER BY received_at DESC, rowid DESC LIMIT ${MAX_OFFLINE_ROWS})`
  ).run()
  return { stored: info.changes === 1 }
}

export function listOfflineResults(db) {
  return db.prepare('SELECT * FROM offline_results ORDER BY received_at DESC LIMIT 200').all().map(row => ({
    clientId: row.client_id,
    packetId: row.packet_id,
    studentNo: row.student_no,
    name: row.student_name,
    score: row.score,
    total: row.total,
    wrong: JSON.parse(row.wrong_json),
    completedAt: row.completed_at,
    receivedAt: row.received_at
  }))
}
