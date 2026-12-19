import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readBoard, generateLevels, parseOperation, areLevelsValid } from '../backend/tahta-ai.js'

const sample = JSON.parse(readFileSync(new URL('../docs/tek-tahta.json', import.meta.url), 'utf8'))
const operation = parseOperation(sample.text)
const withLevel = (level, text) => ({ ...sample.levels, [level]: text })

test('model yokken okuma elle girişe yönlendirir', async () => {
  assert.deepEqual(await readBoard({ bytes: Buffer.from(''), mimeType: 'image/png' }), {
    text: '',
    needsReview: true
  })
})

test('üretim etiketli hazır örneği döndürür ve örnek dışarıdan değiştirilemez', async () => {
  const first = await generateLevels(sample.text)
  assert.deepEqual(first, { levels: sample.levels, source: 'sample' })
  first.levels.basic = ''
  assert.deepEqual((await generateLevels(sample.text)).levels, sample.levels)
})

test('konu dışı metin hazır örneğe çevrilmez', async () => {
  for (const text of ['', 'Fotosentez', '3 + 4 = 7', '1/2 - 1/4', '1/0 + 1/4'])
    await assert.rejects(generateLevels(text), { code: 'no_fraction_sum' }, text)
})

test('çok satırlı tahtada ilk işlem ve değeri bulunur', () => {
  const board = 'Kesirlerde Toplama\n1/2 + 1/4 = ?\n1/2 = 2/4\n2/4 + 1/4 = 3/4'
  assert.deepEqual(parseOperation(board).terms, [[1, 2], [1, 4]])
})

test('farklı sonuçlu iki işlem reddedilir', () => {
  assert.throws(() => parseOperation('1/2 + 1/4\n1/3 + 1/6'), { code: 'conflicting_sums' })
})

test('ortak örnek doğrulamadan geçer', () => {
  assert.equal(areLevelsValid(sample.levels, operation), true)
})

test('geçerli yazım biçimleri kabul edilir', () => {
  for (const text of [
    '- 1/2 + 1/4: paylar 2 + 1 = 3 olur, 2/4 + 1/4 = 3/4.',
    '1 × 2 = 2 ve 2 × 2 = 4 olduğundan 1/2 = 2/4. 1/2 + 1/4 = 3/4',
    '1/4 + 1/2 = 6/8 = 3/4'
  ]) assert.equal(areLevelsValid(withLevel('standard', text), operation), true, text)
  const improper = parseOperation('1/2 + 2/3')
  const levels = {
    basic: '1/2 + 2/3 = 7/6',
    standard: '1/2 + 2/3 = 3/6 + 4/6 = 7/6',
    advanced: '1/2 + 2/3 = 7/6 = 1 1/6'
  }
  assert.equal(areLevelsValid(levels, improper), true)
})

test('hatalı anlatımlar reddedilir', () => {
  for (const text of [
    '',
    '1/2 + 1/4 = 2/6',
    '1/2 = 3/4 ve 1/2 + 1/4 = 3/4',
    '1/3 + 5/12 = 3/4',
    '1/2 ile 1/4 toplanır.',
    '1/4 + 1/2 = ? Önce 2/4 + 2/4 = 4/4 = 1. Bu da 1/2 + 1/4 = 3/4 eder.'
  ]) assert.equal(areLevelsValid(withLevel('advanced', text), operation), false, text)
  assert.equal(areLevelsValid(withLevel('advanced', sample.levels.basic), operation), false)
  assert.equal(areLevelsValid({ basic: sample.levels.basic }, operation), false)
  assert.equal(areLevelsValid(null, operation), false)
})
