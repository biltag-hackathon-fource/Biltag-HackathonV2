import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPractice } from '../frontend/fractions.js'
import { areLevelsValid, generateLevels, parseOperation } from '../backend/tahta-ai.js'

test('cihazda işlem çözümü ağ ve yapay zekâ olmadan üç anlatım üretir', t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('network disabled') })
  const result = createPractice('2/4 + 5/7')
  assert.equal(result.expression, '2/4 + 5/7')
  assert.equal(result.result, '17/14')
  assert.equal(result.common, 28)
  assert.equal(result.total, 34)
  assert.match(result.levels.basic, /2\/4 için 14 parça, 5\/7 için 20 parça/)
  assert.match(result.levels.standard, /34\/28 = 17\/14/)
  assert.match(result.levels.advanced, /3\/14 litre fazladır/)
  assert.equal(fetch.mock.callCount(), 0)
})

test('sunucunun hazır kalıbı ile öğrencinin cihazındaki hesap aynı anlatımları üretir', async t => {
  const key = process.env.GEMINI_API_KEY
  delete process.env.GEMINI_API_KEY
  t.after(() => { if (key !== undefined) process.env.GEMINI_API_KEY = key })
  for (const text of [
    '2/4 + 5/7', '1/2 + 1/4 = ?', '3/8 + 5/8', '0/4 + 1/2', '1/3 + 1/6 + 1/4',
    '1 1/2 + 1/4', '1 + 1/2', '1/99 + 1/98', '½ + ¼', '5/12 + 1/4 = 8/12'
  ]) {
    const local = createPractice(text)
    const server = await generateLevels(text)
    assert.equal(server.source, 'template')
    assert.deepEqual(local.levels, server.levels, text)
    assert.ok(areLevelsValid(local.levels, parseOperation(local.expression)), text)
  }
})

test('doğru sonuç yazılabilir ve farklı kesir gösterimleri sadeleştirilir', () => {
  assert.equal(createPractice('  2 / 4 +  5 / 7 = 34/28 ').result, '17/14')
  assert.equal(createPractice('3/8+5/8=1').result, '1')
  assert.equal(createPractice('1/2+1/4 =').result, '3/4')
  assert.equal(createPractice('1/2 + 2/3 = 1 1/6').result, '7/6')
  assert.equal(createPractice('1/2 + 1/2').total, 2)
})

test('yanlış girdi tahmin edilmez, sıfır payda, taşma ve yanlış sonuç açıklanır', () => {
  assert.throws(() => createPractice('2/4, 5/7'), /artı/)
  assert.throws(() => createPractice('2/0 + 5/7'), /sıfır/)
  assert.throws(() => createPractice('1/2 + 1/4 = 2/6'), /uyuşmuyor/)
  assert.throws(() => createPractice('1/9999999999999999999 + 1/4'), /büyük/)
  for (const text of [
    '', '1/2', '1/2 - 1/4', '-1/2 + 1/2', '2 + 3', '1/2 + 1/4 +', '1/2 + + 1/4',
    '1/2 + 1/4 = 3/4 = 1', '1/2 + 1/4 xyz', '1/2 + 1/?', '1/2 + 1/4 = 1/0'
  ]) assert.throws(() => createPractice(text), RangeError, text)
})

test('web önbelleğinde bireysel ekranın tüm yerel betikleri bulunur', () => {
  const worker = readFileSync(new URL('../frontend/sw.js', import.meta.url), 'utf8')
  for (const file of ['ogrenci.html', 'ogrenci.js', 'practice.js', 'fractions.js', 'style.css', 'speech.js', 'api.js', 'packet.js'])
    assert.ok(worker.includes(`'./${file}'`), file)
})
