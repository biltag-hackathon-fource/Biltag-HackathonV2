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
    '1/2 + 1/4 = 2/4 + 1/4 = 3/8',
    '1/2 = 3/4 ve 1/2 + 1/4 = 3/4',
    '1/3 + 5/12 = 3/4',
    '1/2 ile 1/4 toplanır.',
    '1/4 + 1/2 = ? Önce 2/4 + 2/4 = 4/4 = 1. Bu da 1/2 + 1/4 = 3/4 eder.'
  ]) assert.equal(areLevelsValid(withLevel('advanced', text), operation), false, text)
  assert.equal(areLevelsValid(withLevel('advanced', sample.levels.basic), operation), false)
  assert.equal(areLevelsValid({ basic: sample.levels.basic }, operation), false)
  assert.equal(areLevelsValid(null, operation), false)
})

const hasConsistentMath = statement =>
  areLevelsValid(withLevel('advanced', `${statement}. 1/2 + 1/4 = 3/4.`), operation)

test('tahtadaki sonuç doğruysa veya yazılmamışsa üretim yapılır', async () => {
  for (const text of [
    '1/2 + 1/4 = 3/4',
    '1/2 + 1/4 = 2/4 + 1/4 = 3/4',
    '1/2 + 1/4',
    '1/2 + 1/4 = ?',
    '1/2 + 1/4\n= 2/4 + 1/4\n= 3/4',
    '1/2 + 1/4 =\n1/2 = 2/4',
    '1) 1/2 + 1/4 = 3/4',
    '(1/2 + 1/4 = 3/4)',
    '? + 1/4 = 3/4\n1/2 + 1/4 = 3/4'
  ]) assert.equal((await generateLevels(text)).source, 'sample', text)
})

test('tahtadaki yanlış sonuç wrong_result verir', async () => {
  for (const text of [
    '1/2 + 1/4 = 2/6',
    '1/2 + 1/4 = 2/4 + 1/4 = 3/8',
    '1/2 + 1/4\n= 2/4 + 1/4\n= 3/8',
    '1/2 = 2/6\n1/2 + 1/4 = 3/4',
    '1/2 + 1/4 = 1/0',
    '1/2 + 1/4 = 2/4 + 1/6'
  ]) await assert.rejects(generateLevels(text), { code: 'wrong_result' }, text)
})

test('parseOperation sonucu denetlemez, çelişen toplamları ayırır', () => {
  assert.deepEqual(parseOperation('1/2 + 1/4 = 2/6').terms, [[1, 2], [1, 4]])
  assert.throws(() => parseOperation('2/4 + 1/4 = 3/4 ve 1/3 + 1/3 = 2/3'), { code: 'conflicting_sums' })
  assert.throws(() => parseOperation('0,5 + 0,25 = 0,75'), { code: 'no_fraction_sum' })
  assert.throws(() => parseOperation('2/4 + 0,5'), { code: 'no_fraction_sum' })
})

test('ayrı satırlardaki farklı işlemler conflicting_sums olarak kalır', async () => {
  await assert.rejects(generateLevels('2/4 + 1/4 = 3/4 ve 1/3 + 1/3 = 2/3'), { code: 'conflicting_sums' })
  await assert.rejects(generateLevels('3 + 4 = 8'), { code: 'no_fraction_sum' })
})

test('tam sayılı, çok terimli ve sadeleşmemiş toplamlar doğru hesaplanır', async () => {
  for (const text of ['1 1/2 + 1/4 = 1 3/4', '1/2 + 1/4 + 1/8 = 7/8', '10/20 + 5/20 = 15/20'])
    assert.equal((await generateLevels(text)).source, 'sample', text)
})

test('dört işlem, parantez ve öncelik içeren doğru eşitlikler kabul edilir', () => {
  for (const statement of [
    '1/2 = (1 × 2)/(2 × 2) = 2/4',
    '1 - 3/4 = 1/4',
    '1 − 3/4 = 1/4',
    '1/3 = (1 × 2)/(3 × 2) = 2/6',
    '3/4 ÷ 3 = 1/4',
    '2 × 3/4 = 3/2',
    '1 + 2 × 3 = 7',
    '(1 + 2) × 3 = 9',
    '1 - 1/2 - 1/4 = 1/4',
    '8 ÷ 4 ÷ 2 = 1',
    '1 - (1/2 + 1/4) = 1/4',
    '1/4 - 1/2 = -1/4',
    '2 x 2 = 4 ve 2 * 3 = 6',
    '**3/4 = 6/8**',
    '* 3/4 = 6/8',
    'Sonuç = 3/4'
  ]) assert.equal(hasConsistentMath(statement), true, statement)
})

test('yanlış eşitlikler reddedilir', () => {
  for (const statement of [
    '1/2 = (1 × 2)/(2 × 2) = 3/4',
    'Geriye 1 - 3/4 = 2/4 kalır',
    '3/4 ÷ 3 = 1/2',
    '2 × 3/4 = 6/8',
    '1 + 2 × 3 = 9',
    '1 - 1/2 - 1/4 = 3/4',
    '1/2 - 1/4 = -1/4',
    '1 ÷ 0 = 0',
    '1 - (1/2 + 1/4) = 3/4'
  ]) assert.equal(hasConsistentMath(statement), false, statement)
})

test('ondalık sayılar kesir olarak karşılaştırılır', () => {
  for (const text of ['1/2 + 1/4 = 0,75 = 3/4', '1/2 + 1/4 = 0.75 = 3/4'])
    assert.equal(areLevelsValid(withLevel('advanced', text), operation), true, text)
  assert.equal(hasConsistentMath('3/4 = 0,7'), false)
})

test('bozuk parantezli veya işaretli okuma çökmez', async () => {
  for (const text of ['(1/2 1/4) = 3/4\n1/2 + 1/4', '1/2 + 1/4 = (', ')( 1/2 + 1/4 = () 3/4', '3/4 + + = 1/2\n1/2 + 1/4'])
    assert.equal((await generateLevels(text)).source, 'sample', text)
})

test('iki nokta bölme olarak hesaplanır', async () => {
  for (const statement of ['1/2 : 2 = 1/4', '6:3 = 2', '(1 + 2) : 3 = 1', '1/2 = (2 : 2)/(4 : 2)'])
    assert.equal(hasConsistentMath(statement), true, statement)
  for (const statement of ['1/2 : 2 = 1/2', '6 : 2 = 2', '6:3 = 3'])
    assert.equal(hasConsistentMath(statement), false, statement)
  assert.equal((await generateLevels('1/2 + 1/4 = 3/4\n6 : 3 = 2')).source, 'sample')
  await assert.rejects(generateLevels('1/2 + 1/4 = 3/4\n6 : 2 = 2'), { code: 'wrong_result' })
})

test('başlık ve saatteki iki nokta bölme sayılmaz', async () => {
  for (const text of [
    'Adım 1: 1/2 + 1/4 = 3/4',
    'Toplama : 1/2 + 1/4 = 3/4',
    'Soru 1:1/2 + 1/4',
    'Saat 09:00 – 12:00\n1/2 + 1/4 = 3/4'
  ]) assert.equal((await generateLevels(text)).source, 'sample', text)
})
