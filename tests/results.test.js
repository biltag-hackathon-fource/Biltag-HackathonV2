import { test } from 'node:test'
import assert from 'node:assert/strict'
import { queueResult, flushResults, pendingResultCount, addCards, listCards } from '../frontend/results.js'

const result = id => ({ clientId: id, score: 0, total: 1, wrong: [] })

test('ağ hatasında sonuç kuyrukta kalır, bağlantı gelince gönderilir', async () => {
  queueResult(result('a'))
  queueResult(result('b'))
  const offline = await flushResults(async () => { throw Object.assign(new Error('x'), { code: 'network_error' }) })
  assert.deepEqual(offline, { sent: 0, pending: 2 })

  const sentIds = []
  const online = await flushResults(async item => { sentIds.push(item.clientId) })
  assert.deepEqual(online, { sent: 2, pending: 0 })
  assert.deepEqual(sentIds, ['a', 'b'])
  assert.equal(pendingResultCount(), 0)
})

test('aynı soru tekrar yanlış yapılınca tek Bilgi Kartı kalır', () => {
  const miss = { question: '1/2 + 1/4?', chosen: '2/6', correct: '3/4', note: '' }
  addCards([miss])
  addCards([miss])
  const cards = listCards().filter(card => card.question === miss.question)
  assert.equal(cards.length, 1)
  assert.equal(cards[0].missed, 2)
})
