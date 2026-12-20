import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeQuestionPacket, decodePacket } from '../frontend/packet.js'

const input = {
  lessonId: 'yerel-1',
  questions: [{ id: 'q1', text: '1/2 + 1/4 kaçtır?', choices: ['2/6', '3/4'], key: 1, note: 'Paydaları eşitle.' }]
}

test('şifreli soru paketi doğru seçeneği ve açıklamayı taşır', async () => {
  const code = await encodeQuestionPacket(input, { passcode: 'sinif5A' })
  const packet = await decodePacket(code, { passcode: 'sinif5A' })
  assert.equal(packet.questions[0].key, 1)
  assert.equal(packet.questions[0].note, 'Paydaları eşitle.')
})

test('şifresiz pakette cevap anahtarı taşınmaz', async () => {
  const code = await encodeQuestionPacket(input)
  const packet = await decodePacket(code)
  assert.equal('key' in packet.questions[0], false)
})
