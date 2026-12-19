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

// Ders ve oturum çifti için tek deneme: yoksa açar, varsa aynısını (ilk düzeyiyle) döner.
export function openAttempt(db, { lessonId, sessionId, level }) {
  if (!LEVELS.includes(level)) fail('invalid_level')
  if (!filled(sessionId)) fail('invalid_session')
  const lesson = findLesson(db, lessonId)
  if (lesson.status !== 'published') fail('not_published')
  db.prepare(
    'INSERT INTO attempts (id, lesson_id, session_id, level) VALUES (?, ?, ?, ?) ON CONFLICT (lesson_id, session_id) DO NOTHING'
  ).run(randomUUID(), lessonId, sessionId, level)
  const attempt = db.prepare(
    'SELECT id, level, answers_json, submitted_at FROM attempts WHERE lesson_id = ? AND session_id = ?'
  ).get(lessonId, sessionId)
  return {
    attemptId: attempt.id,
    level: attempt.level,
    material: JSON.parse(lesson.levels_json)[attempt.level],
    questions: publicQuestions(),
    result: attempt.submitted_at ? studentResult(attempt.answers_json) : null
  }
}

// Teslim tek işlemde yazılır. Zaten teslim edildiyse mevcut sonuç döner, hiçbir şey yazılmaz.
export function submitAttempt(db, { attemptId, sessionId, answers }) {
  return transaction(db, () => {
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) ?? fail('not_found')
    if (attempt.session_id !== sessionId) fail('forbidden')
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

// Sınıf özeti: yalnızca teslim edilmiş denemeler. Tekrar önerisi en düşük oranlı kazanım,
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

  if (completed === 0) return { completed, objectives: list, recommendation: null, message: 'Henüz teslim yok' }

  let lowest = null
  for (const o of list) {
    if (o.correct < o.total && (!lowest || o.correct * lowest.total < lowest.correct * o.total)) lowest = o
  }
  if (!lowest) return { completed, objectives: list, recommendation: null, message: 'Tekrar gerekmiyor' }
  return {
    completed,
    objectives: list,
    recommendation: { id: lowest.id, label: lowest.label },
    message: `Tekrar önerisi: ${lowest.label}`
  }
}
