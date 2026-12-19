import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  grade, publicQuestions, objectives, validateAnswers, assess, QUESTION_IDS
} from '../core/assessment.js'

const sample = JSON.parse(readFileSync(new URL('../docs/tek-tahta.json', import.meta.url), 'utf8'))
const PRIVATE_WORDS = ['answer', 'objective', 'support', 'serverOnly']

test('grade doğru ve yanlış seçimi ayırır', () => {
  const q = { choices: ['3', '6', '9'], answer: 1, objective: 'common' }
  assert.deepEqual(grade(q, 1), { correct: true, missing: [] })
  assert.deepEqual(grade(q, 0), { correct: false, missing: ['common'] })
})

test('grade geçersiz indeksi reddeder', () => {
  const q = { choices: ['a', 'b'], answer: 0, objective: 'x' }
  for (const bad of [-1, 2, 1.5, '0', null, undefined]) {
    assert.throws(() => grade(q, bad), RangeError)
  }
})

test('öğrenciye giden sorular yalnızca id, metin ve seçenek içerir', () => {
  const qs = publicQuestions()
  assert.deepEqual(qs.map(q => q.id), ['q1', 'q2', 'q3'])
  for (const q of qs) assert.deepEqual(Object.keys(q).sort(), ['choices', 'id', 'text'])
  const json = JSON.stringify(qs)
  for (const word of PRIVATE_WORDS) assert.ok(!json.includes(word), `${word} sızdı`)
  for (const s of Object.values(sample.serverOnly)) assert.ok(!json.includes(s.support))
})

test('questions.json dosyasında cevap anahtarı yoktur', () => {
  const raw = readFileSync(new URL('../education/questions.json', import.meta.url), 'utf8')
  for (const word of PRIVATE_WORDS) assert.ok(!raw.includes(word), `${word} dosyada`)
})

test('publicQuestions kopya döner, kaynak değiştirilemez', () => {
  publicQuestions()[0].choices.push('99')
  assert.equal(publicQuestions()[0].choices.length, 3)
})

test('içerik ortak deneme verisiyle aynıdır', () => {
  assert.deepEqual(publicQuestions(), sample.questions)
  for (const id of QUESTION_IDS) {
    const r = assess({ q1: 0, q2: 0, q3: 0, [id]: sample.serverOnly[id].answer })
    assert.equal(r.results.find(x => x.questionId === id).correct, true)
    assert.equal(r.results.find(x => x.questionId === id).objective, sample.serverOnly[id].objective)
  }
})

test('kazanımlar ders sırasındadır', () => {
  assert.deepEqual(objectives().map(o => o.id), ['common', 'equivalent', 'sum'])
})

test('üç geçerli yanıt yoksa doğrulama hata verir', () => {
  const bad = [
    null, undefined, [], 'q1', {},
    { q1: 1, q2: 2 },
    { q1: 1, q2: 2, q3: 0, q4: 0 },
    { q1: 1, q2: 2, q3: 3 },
    { q1: 1, q2: 2, q3: -1 },
    { q1: 1, q2: 2, q3: 0.5 },
    { q1: 1, q2: 2, q3: '0' },
    { q1: 1, q2: 2, q3: null }
  ]
  for (const answers of bad) assert.throws(() => validateAnswers(answers), RangeError)
  assert.deepEqual(validateAnswers({ q3: 0, q1: 1, q2: 2 }), { q1: 1, q2: 2, q3: 0 })
})

test('hepsi doğruysa destek yoktur', () => {
  const r = assess(sample.attempts[0].answers)
  assert.equal(r.score, 3)
  assert.equal(r.total, 3)
  assert.equal(r.support, null)
})

test('eşdeğer kesir yanlışsa pay ve paydayı çarpma örneği gelir', () => {
  const r = assess(sample.attempts[1].answers)
  assert.equal(r.score, 2)
  assert.deepEqual(r.support, { questionId: 'q2', text: sample.serverOnly.q2.support })
  assert.match(r.support.text, /Payı ve paydayı aynı sayıyla çarp/)
})

test('destek ilk yanlış adım için verilir', () => {
  const r = assess({ q1: 0, q2: 2, q3: 1 })
  assert.equal(r.score, 1)
  assert.equal(r.support.questionId, 'q1')
})

test('destek nesnesi cevap indeksini veya kazanımı içermez', () => {
  const r = assess({ q1: 0, q2: 0, q3: 1 })
  assert.deepEqual(Object.keys(r.support).sort(), ['questionId', 'text'])
})
