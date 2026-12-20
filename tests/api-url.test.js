import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getApiBaseUrl } from '../frontend/api.js'

const DEMO_URL = 'https://tek-tahta-demo.vercel.app'

function stubPage(t, { native }) {
  const stubs = {
    document: { querySelector: () => ({ getAttribute: () => DEMO_URL }) },
    localStorage: { getItem: () => null },
    Capacitor: { isNativePlatform: () => native }
  }
  for (const [name, value] of Object.entries(stubs)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else delete globalThis[name]
    })
  }
}

test('web sayfası isteklerini açıldığı sunucuya gönderir', t => {
  stubPage(t, { native: false })
  assert.equal(getApiBaseUrl(), '')
})

test('mobil uygulama sayfada yazan sunucu adresini kullanır', t => {
  stubPage(t, { native: true })
  assert.equal(getApiBaseUrl(), DEMO_URL)
})
