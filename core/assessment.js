// Puanlama ve destek seçimi. Cevap anahtarı yalnızca bu modülde ve sunucuda kalır.
import { readFileSync } from 'node:fs'

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const QUESTIONS = readJson('../education/questions.json')
const { objectives: OBJECTIVES, serverOnly: SERVER_ONLY } = readJson('../education/support.json')

export const QUESTION_IDS = Object.freeze(QUESTIONS.map(q => q.id))

export function grade(question, index) {
  if (!Number.isInteger(index) || index < 0 || index >= question.choices.length)
    throw new RangeError('invalid_choice')
  const correct = question.answer === index
  return { correct, missing: correct ? [] : [question.objective] }
}

// Öğrenciye giden tek biçim: soru kimliği, metin ve seçenekler.
export function publicQuestions() {
  return QUESTIONS.map(({ id, text, choices }) => ({ id, text, choices: [...choices] }))
}

// Kazanımlar ders sırasında (tekrar önerisinde eşitlik bu sırayla bozulur).
export function objectives() {
  return OBJECTIVES.map(({ id, label }) => ({ id, label }))
}

// Tam olarak üç soru için birer tam sayı seçenek indeksi bekler; yoksa RangeError.
export function validateAnswers(answers) {
  if (answers === null || typeof answers !== 'object' || Array.isArray(answers))
    throw new RangeError('invalid_answers')
  const keys = Object.keys(answers)
  if (keys.length !== QUESTION_IDS.length || !QUESTION_IDS.every(id => keys.includes(id)))
    throw new RangeError('invalid_answers')
  const normalized = {}
  for (const q of QUESTIONS) {
    const index = answers[q.id]
    if (!Number.isInteger(index) || index < 0 || index >= q.choices.length)
      throw new RangeError('invalid_answers')
    normalized[q.id] = index
  }
  return normalized
}

// Yanıtları puanlar; destek ilk yanlış soru içindir, hepsi doğruysa null.
// results sunucu içindir (özet kaydı); öğrenciye yalnızca score, total, support gider.
export function assess(answers) {
  const valid = validateAnswers(answers)
  const results = QUESTIONS.map(q => {
    const key = SERVER_ONLY[q.id]
    const { correct } = grade({ ...q, ...key }, valid[q.id])
    return { questionId: q.id, objective: key.objective, correct }
  })
  const firstWrong = results.find(r => !r.correct)
  return {
    score: results.filter(r => r.correct).length,
    total: results.length,
    support: firstWrong
      ? { questionId: firstWrong.questionId, text: SERVER_ONLY[firstWrong.questionId].support }
      : null,
    results
  }
}
