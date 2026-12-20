import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from '../database/store.js'
import { saveOfflineResult, listOfflineResults, TahtaDataError } from '../database/queries.js'

const result = (extra = {}) => ({
  clientId: 'abcdef123456',
  packetId: 'yerel-1-2-3-4:Q',
  studentNo: '1001',
  name: 'Deneme Öğrenci',
  score: 1,
  total: 2,
  completedAt: '2026-12-20T08:00:00.000Z',
  wrong: [{ question: '1/2 + 1/4 kaçtır?', chosen: '2/6', correct: '3/4', note: 'Paydaları eşitle.' }],
  ...extra
})

test('çevrimdışı sonuç kaydedilir ve öğretmene listelenir', () => {
  const db = openDatabase()
  assert.deepEqual(saveOfflineResult(db, result()), { stored: true })
  const [row] = listOfflineResults(db)
  assert.equal(row.score, 1)
  assert.equal(row.wrong[0].correct, '3/4')
})

test('aynı sonuç tekrar gönderilince çoğalmaz', () => {
  const db = openDatabase()
  saveOfflineResult(db, result())
  assert.deepEqual(saveOfflineResult(db, result()), { stored: false })
  assert.equal(listOfflineResults(db).length, 1)
})

test('geçersiz sonuç reddedilir', () => {
  const db = openDatabase()
  for (const bad of [
    result({ score: 3 }),
    result({ studentNo: 'ab' }),
    result({ name: 'A' }),
    result({ clientId: '../x' }),
    result({ wrong: [{}, {}] }),
    result({ completedAt: 'dün' })
  ]) {
    assert.throws(() => saveOfflineResult(db, bad), error => error instanceof TahtaDataError && error.code === 'invalid_result')
  }
})

test('tablo sınırsız büyümez, en yeni 500 kayıt kalır', () => {
  const db = openDatabase()
  for (let i = 0; i < 505; i++) saveOfflineResult(db, result({ clientId: 'kayit' + String(i).padStart(6, '0') }))
  const all = db.prepare('SELECT client_id FROM offline_results').all().map(row => row.client_id)
  assert.equal(all.length, 500)
  assert.equal(all.includes('kayit000000'), false)
  assert.equal(all.includes('kayit000504'), true)
})
