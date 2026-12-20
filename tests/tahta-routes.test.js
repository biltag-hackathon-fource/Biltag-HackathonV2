import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { openDatabase } from '../database/store.js'
import { createLesson } from '../database/queries.js'
import { createAppServer } from '../backend/server.js'
import { SESSION_COOKIE_NAME } from '../backend/tahta-routes.js'
import { MAX_IMAGE_BYTES } from '../backend/tahta-image.js'

const sample = JSON.parse(readFileSync(new URL('../docs/tek-tahta.json', import.meta.url), 'utf8'))

const PNG_BYTES = await sharp({
  create: { width: 120, height: 80, channels: 3, background: { r: 245, g: 245, b: 240 } }
}).png().toBuffer()
const JPEG_BYTES = await sharp({
  create: { width: 120, height: 80, channels: 3, background: { r: 245, g: 245, b: 240 } }
}).jpeg().toBuffer()
const WEBP_BYTES = await sharp({
  create: { width: 120, height: 80, channels: 3, background: { r: 245, g: 245, b: 240 } }
}).webp().toBuffer()
const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8')

function collectKeys(value, keys = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys)
  } else if (value !== null && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      keys.add(key)
      collectKeys(nested, keys)
    }
  }
  return keys
}

function assertNoForbiddenKeys(payload, forbiddenKeys) {
  const found = collectKeys(payload)
  for (const key of forbiddenKeys) {
    assert.equal(found.has(key), false, `Yanıtta gizli alan sızdı: ${key}`)
  }
}

async function startTestServer({ ai } = {}) {
  const db = openDatabase(':memory:')
  const frontendDir = await mkdtemp(path.join(tmpdir(), 'tahta-static-'))
  await writeFile(path.join(frontendDir, 'index.html'), '<!doctype html><html><body>Tek Tahta</body></html>', 'utf8')
  await writeFile(path.join(frontendDir, 'app.js'), 'console.log("tahta");', 'utf8')
  await writeFile(path.join(frontendDir, '.env'), 'SECRET=1234', 'utf8')

  const server = createAppServer({
    db,
    sessionSecret: 'test-secret',
    frontendDir,
    ai
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}`

  const cleanup = async () => {
    await new Promise((resolve) => server.close(resolve))
    try {
      db.close()
    } catch {
      // already closed
    }
    await rm(frontendDir, { recursive: true, force: true })
  }

  return { db, server, baseUrl, frontendDir, cleanup }
}

async function request(baseUrl, urlPath, { method = 'GET', headers = {}, body, cookie } = {}) {
  const reqHeaders = { ...headers }
  if (cookie) reqHeaders.Cookie = cookie

  let payload = body
  if (body !== undefined && typeof body === 'object' && !(body instanceof Uint8Array) && !Buffer.isBuffer(body)) {
    payload = JSON.stringify(body)
    if (!reqHeaders['Content-Type'] && !reqHeaders['content-type']) {
      reqHeaders['Content-Type'] = 'application/json'
    }
  }

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: payload
  })

  const text = await res.text()
  let json = null
  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.includes('application/json') && text.length > 0) {
    json = JSON.parse(text)
  }

  return { res, status: res.status, headers: res.headers, text, json }
}

async function createTeacherCookie(baseUrl) {
  const { res, status, json } = await request(baseUrl, '/api/session', { method: 'POST' })
  assert.equal(status, 201)
  assert.deepEqual(json, { active: true })
  const setCookie = res.headers.get('set-cookie')
  assert.ok(setCookie, 'Set-Cookie başlığı bekleniyor')
  assert.match(setCookie, new RegExp(`^${SESSION_COOKIE_NAME}=[^;]+`))
  assert.match(setCookie, /\bHttpOnly\b/i)
  return setCookie.split(';', 1)[0]
}

describe('HTTP API ve Statik Sunucu', () => {
  let ctx

  beforeEach(async () => {
    ctx = await startTestServer({
      ai: {
        readBoard: async ({ bytes, mimeType }) => ({
          text: `okunan:${mimeType}:${bytes.byteLength}`,
          needsReview: false
        })
      }
    })
  })

  afterEach(async () => {
    if (ctx) {
      await ctx.cleanup()
      ctx = null
    }
  })

  describe('Öğretmen oturumu (/api/session)', () => {
    it('oturum açar, kontrol eder, tahrif edilmiş çerezi reddeder ve siler', async () => {
      const initial = await request(ctx.baseUrl, '/api/session')
      assert.equal(initial.status, 200)
      assert.deepEqual(initial.json, { active: false })
      assert.equal(initial.headers.get('cache-control'), 'no-store')
      assert.equal(initial.headers.get('x-content-type-options'), 'nosniff')

      const cookie = await createTeacherCookie(ctx.baseUrl)

      const active = await request(ctx.baseUrl, '/api/session', { cookie })
      assert.equal(active.status, 200)
      assert.deepEqual(active.json, { active: true })

      const repeatPost = await request(ctx.baseUrl, '/api/session', { method: 'POST', cookie })
      assert.equal(repeatPost.status, 200)
      assert.deepEqual(repeatPost.json, { active: true })

      const tamperedCookie = `${cookie.slice(0, -2)}xx`
      const tamperedSession = await request(ctx.baseUrl, '/api/session', { cookie: tamperedCookie })
      assert.equal(tamperedSession.status, 200)
      assert.deepEqual(tamperedSession.json, { active: false })

      const forged = await request(ctx.baseUrl, '/api/lessons', {
        cookie: `${SESSION_COOKIE_NAME}=00000000-0000-0000-0000-000000000000.forged`
      })
      assert.equal(forged.status, 401)
      assert.equal(forged.json.code, 'unauthorized')

      const deleted = await request(ctx.baseUrl, '/api/session', { method: 'DELETE', cookie })
      assert.equal(deleted.status, 200)
      assert.deepEqual(deleted.json, { active: false })
      assert.match(deleted.headers.get('set-cookie') ?? '', /Max-Age=0/i)
    })
  })

  describe('Tahta görseli okuma (POST /api/board/read)', () => {
    it('yetkisiz isteği 401 ile reddeder', async () => {
      const res = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        headers: { 'Content-Type': 'image/png' },
        body: PNG_BYTES
      })
      assert.equal(res.status, 401)
      assert.equal(res.json.code, 'unauthorized')
    })

    it('ham PNG, JPEG ve WebP görsellerini kabul eder', async () => {
      const cookie = await createTeacherCookie(ctx.baseUrl)

      for (const [contentType, bytes] of [
        ['image/png', PNG_BYTES],
        ['image/jpeg', JPEG_BYTES],
        ['image/webp', WEBP_BYTES],
        ['application/octet-stream', PNG_BYTES]
      ]) {
        const res = await request(ctx.baseUrl, '/api/board/read', {
          method: 'POST',
          cookie,
          headers: { 'Content-Type': contentType },
          body: bytes
        })
        assert.equal(res.status, 200)
        assert.equal(res.json.mimeType, 'image/jpeg')
        assert.equal(res.json.width, 120)
        assert.equal(res.json.height, 80)
        assert.ok(res.json.byteLength > 0)
        assert.equal(res.json.needsReview, false)
        assert.equal(res.json.text, `okunan:image/jpeg:${res.json.byteLength}`)
      }
    })

    it('JSON Base64 ve Data URL görsellerini kabul eder', async () => {
      const cookie = await createTeacherCookie(ctx.baseUrl)

      const rawB64 = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        cookie,
        body: { image: PNG_BYTES.toString('base64') }
      })
      assert.equal(rawB64.status, 200)
      assert.equal(rawB64.json.mimeType, 'image/jpeg')
      assert.equal(rawB64.json.width, 120)
      assert.equal(rawB64.json.height, 80)

      const dataUrl = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        cookie,
        body: {
          image: `data:image/jpeg;base64,${JPEG_BYTES.toString('base64')}`,
          mimeType: 'image/jpeg'
        }
      })
      assert.equal(dataUrl.status, 200)
      assert.equal(dataUrl.json.mimeType, 'image/jpeg')
      assert.equal(dataUrl.json.width, 120)
      assert.equal(dataUrl.json.height, 80)
    })

    it('çok küçük görseli (32x32) 400 image_too_small ile reddeder', async () => {
      const cookie = await createTeacherCookie(ctx.baseUrl)
      const tinyPng = await sharp({
        create: { width: 32, height: 32, channels: 3, background: { r: 255, g: 255, b: 255 } }
      }).png().toBuffer()

      const res = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        cookie,
        headers: { 'Content-Type': 'image/png' },
        body: tinyPng
      })
      assert.equal(res.status, 400)
      assert.equal(res.json.code, 'image_too_small')
    })

    it('EXIF Orientation 6 (300x150) ve büyük görseli (2400x1600) doğru ön işleyip readBoard\'a iletir', async () => {
      let captured = null
      const customCtx = await startTestServer({
        ai: {
          readBoard: async ({ bytes, mimeType }) => {
            captured = { bytes, mimeType }
            return { text: '1/2 + 1/4 = 3/4', needsReview: false }
          }
        }
      })
      try {
        const cookie = await createTeacherCookie(customCtx.baseUrl)

        const rotatedInput = await sharp({
          create: { width: 300, height: 150, channels: 3, background: { r: 240, g: 240, b: 235 } }
        }).jpeg().withMetadata({ orientation: 6 }).toBuffer()

        const rotRes = await request(customCtx.baseUrl, '/api/board/read', {
          method: 'POST',
          cookie,
          headers: { 'Content-Type': 'image/jpeg' },
          body: rotatedInput
        })
        assert.equal(rotRes.status, 200)
        assert.equal(rotRes.json.mimeType, 'image/jpeg')
        assert.equal(rotRes.json.width, 150)
        assert.equal(rotRes.json.height, 300)
        assert.equal(captured.mimeType, 'image/jpeg')
        const rotMeta = await sharp(captured.bytes).metadata()
        assert.equal(rotMeta.width, 150)
        assert.equal(rotMeta.height, 300)
        assert.equal(rotMeta.channels, 3)

        const largeInput = await sharp({
          create: { width: 2400, height: 1600, channels: 3, background: { r: 250, g: 250, b: 245 } }
        }).png().toBuffer()

        const largeRes = await request(customCtx.baseUrl, '/api/board/read', {
          method: 'POST',
          cookie,
          headers: { 'Content-Type': 'image/png' },
          body: largeInput
        })
        assert.equal(largeRes.status, 200)
        assert.equal(largeRes.json.mimeType, 'image/jpeg')
        assert.equal(largeRes.json.width, 1600)
        assert.equal(largeRes.json.height, 1067)
        assert.equal(captured.mimeType, 'image/jpeg')
        const largeMeta = await sharp(captured.bytes).metadata()
        assert.equal(largeMeta.width, 1600)
        assert.equal(largeMeta.height, 1067)
      } finally {
        await customCtx.cleanup()
      }
    })

    it('boş, 5 MB üzeri, desteklenmeyen format ve MIME uyuşmazlığını reddeder', async () => {
      const cookie = await createTeacherCookie(ctx.baseUrl)

      const empty = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        cookie,
        headers: { 'Content-Type': 'image/png' },
        body: Buffer.alloc(0)
      })
      assert.equal(empty.status, 400)
      assert.equal(empty.json.code, 'empty_image')

      const oversized = Buffer.concat([PNG_BYTES, Buffer.alloc(MAX_IMAGE_BYTES + 1 - PNG_BYTES.length)])
      const tooLarge = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        cookie,
        headers: { 'Content-Type': 'image/png' },
        body: oversized
      })
      assert.equal(tooLarge.status, 413)
      assert.equal(tooLarge.json.code, 'image_too_large')

      const svg = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        cookie,
        headers: { 'Content-Type': 'image/png' },
        body: SVG_BYTES
      })
      assert.equal(svg.status, 415)
      assert.equal(svg.json.code, 'unsupported_image_format')

      const unsupportedType = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        cookie,
        headers: { 'Content-Type': 'text/plain' },
        body: 'merhaba'
      })
      assert.equal(unsupportedType.status, 415)
      assert.equal(unsupportedType.json.code, 'unsupported_media_type')

      const mismatch = await request(ctx.baseUrl, '/api/board/read', {
        method: 'POST',
        cookie,
        headers: { 'Content-Type': 'image/jpeg' },
        body: PNG_BYTES
      })
      assert.equal(mismatch.status, 415)
      assert.equal(mismatch.json.code, 'mime_mismatch')
    })
  })

  describe('Ders oluşturma, listeleme, izolasyon ve yayımlama', () => {
    it('ders oluşturma, konu dışı metin reddi, hazır örnek ve yayımlama akışını doğrular', async () => {
      const cookie = await createTeacherCookie(ctx.baseUrl)

      const offTopic = await request(ctx.baseUrl, '/api/lessons', {
        method: 'POST',
        cookie,
        body: { text: 'Bugün hava çok güzel' }
      })
      assert.equal(offTopic.status, 422)
      assert.equal(offTopic.json.code, 'no_fraction_sum')

      const wrongResult = await request(ctx.baseUrl, '/api/lessons', {
        method: 'POST',
        cookie,
        body: { text: '1/2 + 1/4 = 2/3' }
      })
      assert.equal(wrongResult.status, 422)
      assert.deepEqual(wrongResult.json, {
        code: 'wrong_result',
        error: 'Tahtadaki sonuç hatalı görünüyor, metni kontrol edin.'
      })

      const created = await request(ctx.baseUrl, '/api/lessons', {
        method: 'POST',
        cookie,
        body: { text: sample.text }
      })
      assert.equal(created.status, 201)
      assert.equal(created.json.status, 'draft')
      assert.ok(created.json.id)
      assert.deepEqual(Object.keys(created.json.levels).sort(), ['advanced', 'basic', 'standard'])

      const published = await request(ctx.baseUrl, `/api/lessons/${created.json.id}/publish`, {
        method: 'POST',
        cookie
      })
      assert.equal(published.status, 200)
      assert.equal(published.json.status, 'published')
      assert.deepEqual(published.json.levels, ['basic', 'standard', 'advanced'])

      const sampled = await request(ctx.baseUrl, '/api/lessons/sample', {
        method: 'POST',
        cookie
      })
      assert.equal(sampled.status, 201)
      assert.equal(sampled.json.source, 'sample')
      assert.equal(sampled.json.status, 'published')

      // Eksik düzeyli ders yayımlanamaz
      const ownerSession = cookie.split('=')[1].split('.')[0]
      const incomplete = createLesson(ctx.db, {
        ownerSession,
        text: '1/2 + 1/4',
        levels: { basic: 'basit', standard: '', advanced: 'ileri' },
        source: 'manual'
      })
      const incompletePub = await request(ctx.baseUrl, `/api/lessons/${incomplete.id}/publish`, {
        method: 'POST',
        cookie
      })
      assert.equal(incompletePub.status, 409)
      assert.equal(incompletePub.json.code, 'incomplete_levels')
    })

    it('öğretmen ders listesi ve tekil ders erişiminde oturum izolasyonu uygular', async () => {
      const cookieA = await createTeacherCookie(ctx.baseUrl)
      const cookieB = await createTeacherCookie(ctx.baseUrl)

      const lessonA = await request(ctx.baseUrl, '/api/lessons/sample', { method: 'POST', cookie: cookieA })
      const lessonB = await request(ctx.baseUrl, '/api/lessons/sample', { method: 'POST', cookie: cookieB })
      assert.equal(lessonA.status, 201)
      assert.equal(lessonB.status, 201)

      const listA = await request(ctx.baseUrl, '/api/lessons', { cookie: cookieA })
      assert.equal(listA.status, 200)
      assert.equal(listA.json.lessons.length, 1)
      assert.equal(listA.json.lessons[0].id, lessonA.json.id)

      const forbiddenGet = await request(ctx.baseUrl, `/api/lessons/${lessonA.json.id}`, { cookie: cookieB })
      assert.equal(forbiddenGet.status, 403)
      assert.equal(forbiddenGet.json.code, 'forbidden')

      const ownGet = await request(ctx.baseUrl, `/api/lessons/${lessonA.json.id}`, { cookie: cookieA })
      assert.equal(ownGet.status, 200)
      assert.equal(ownGet.json.id, lessonA.json.id)

      const missing = await request(ctx.baseUrl, '/api/lessons/olmayan-ders', { cookie: cookieA })
      assert.equal(missing.status, 404)
      assert.equal(missing.json.code, 'not_found')
    })
  })

  describe('Öğrenci denemeleri, özet, detaylar ve gizlilik', () => {
    it('deneme açma, yenileme, çakışma, çift teslim idempotentliği, özet ve detayları doğrular', async () => {
      const teacherA = await createTeacherCookie(ctx.baseUrl)
      const teacherB = await createTeacherCookie(ctx.baseUrl)

      // Taslak derste deneme açılamaz
      const draft = await request(ctx.baseUrl, '/api/lessons', {
        method: 'POST',
        cookie: teacherA,
        body: { text: sample.text }
      })
      const draftAttempt = await request(ctx.baseUrl, `/api/lessons/${draft.json.id}/attempts`, {
        method: 'POST',
        body: { studentNo: '1001', name: 'Deneme Öğrenci 1001', level: 'basic' }
      })
      assert.equal(draftAttempt.status, 409)
      assert.equal(draftAttempt.json.code, 'not_published')

      // Yayımlanmış örnek ders
      const lesson = await request(ctx.baseUrl, '/api/lessons/sample', { method: 'POST', cookie: teacherA })
      const lessonId = lesson.json.id

      const open1 = await request(ctx.baseUrl, `/api/lessons/${lessonId}/attempts`, {
        method: 'POST',
        body: { studentNo: '1001', name: 'Deneme Öğrenci 1001', level: 'basic' }
      })
      assert.equal(open1.status, 200)
      assert.equal(open1.json.level, 'basic')
      assert.equal(open1.json.result, null)
      assertNoForbiddenKeys(open1.json, ['answer', 'objective', 'serverOnly', 'correct', 'support'])

      // Yenilemede aynı deneme gelir (düzey değişse bile)
      const reopen1 = await request(ctx.baseUrl, `/api/lessons/${lessonId}/attempts`, {
        method: 'POST',
        body: { studentNo: '1001', name: 'Deneme Öğrenci 1001', level: 'advanced' }
      })
      assert.equal(reopen1.status, 200)
      assert.equal(reopen1.json.attemptId, open1.json.attemptId)
      assert.equal(reopen1.json.level, 'basic')

      // Numara-isim çakışması -> 409 student_mismatch
      const mismatch = await request(ctx.baseUrl, `/api/lessons/${lessonId}/attempts`, {
        method: 'POST',
        body: { studentNo: '1001', name: 'Farklı İsim', level: 'basic' }
      })
      assert.equal(mismatch.status, 409)
      assert.equal(mismatch.json.code, 'student_mismatch')

      // Başka öğrenci numarasıyla teslim reddedilir -> 403
      const wrongStudentSubmit = await request(ctx.baseUrl, `/api/attempts/${open1.json.attemptId}/submit`, {
        method: 'POST',
        body: { studentNo: '1002', answers: sample.attempts[0].answers }
      })
      assert.equal(wrongStudentSubmit.status, 403)
      assert.equal(wrongStudentSubmit.json.code, 'forbidden')

      // İlk teslim ve çift teslim idempotentliği
      const submit1 = await request(ctx.baseUrl, `/api/attempts/${open1.json.attemptId}/submit`, {
        method: 'POST',
        body: { studentNo: '1001', answers: sample.attempts[0].answers }
      })
      assert.equal(submit1.status, 200)
      assert.deepEqual(submit1.json, { score: 3, total: 3, support: null })
      assertNoForbiddenKeys(submit1.json, ['answer', 'objective', 'serverOnly', 'correct'])

      const submit1Again = await request(ctx.baseUrl, `/api/attempts/${open1.json.attemptId}/submit`, {
        method: 'POST',
        body: { studentNo: '1001', answers: { q1: 0, q2: 0, q3: 1 } }
      })
      assert.equal(submit1Again.status, 200)
      assert.deepEqual(submit1Again.json, submit1.json)

      // İkinci öğrenci (q2 yanlış)
      const open2 = await request(ctx.baseUrl, `/api/lessons/${lessonId}/attempts`, {
        method: 'POST',
        body: { studentNo: '1002', name: 'Deneme Öğrenci 1002', level: 'advanced' }
      })
      const submit2 = await request(ctx.baseUrl, `/api/attempts/${open2.json.attemptId}/submit`, {
        method: 'POST',
        body: { studentNo: '1002', answers: sample.attempts[1].answers }
      })
      assert.equal(submit2.status, 200)
      assert.equal(submit2.json.score, 2)
      assert.equal(submit2.json.total, 3)
      assert.equal(submit2.json.support.questionId, 'q2')
      assertNoForbiddenKeys(submit2.json, ['answer', 'objective', 'serverOnly', 'correct'])

      // Sınıf özeti
      const summary = await request(ctx.baseUrl, `/api/lessons/${lessonId}/summary`, { cookie: teacherA })
      assert.equal(summary.status, 200)
      assert.equal(summary.json.completed, 2)
      assert.deepEqual(
        Object.fromEntries(summary.json.objectives.map(o => [o.id, o.percent])),
        sample.expected.objectives
      )
      assert.equal(summary.json.recommendation.id, 'equivalent')
      assertNoForbiddenKeys(summary.json, ['answer', 'serverOnly', 'owner_session'])

      // Detayları göster: toplu ve tekil
      const details = await request(ctx.baseUrl, `/api/lessons/${lessonId}/students`, { cookie: teacherA })
      assert.equal(details.status, 200)
      assert.equal(details.json.lessonId, lessonId)
      assert.equal(details.json.completed, 2)
      assert.deepEqual(details.json.students.map(s => s.studentNo), ['1001', '1002'])
      assertNoForbiddenKeys(details.json, ['answer', 'serverOnly', 'owner_session'])

      const detail1002 = await request(ctx.baseUrl, `/api/lessons/${lessonId}/students/1002`, { cookie: teacherA })
      assert.equal(detail1002.status, 200)
      assert.equal(detail1002.json.studentNo, '1002')
      assert.equal(detail1002.json.score, 2)
      assert.deepEqual(detail1002.json.missingObjectives, [
        { id: 'equivalent', label: 'Eşdeğer kesir oluşturma' }
      ])
      assert.equal(detail1002.json.support.questionId, 'q2')
      assert.equal(detail1002.json.questions.find(q => q.questionId === 'q2').correct, false)
      assertNoForbiddenKeys(detail1002.json, ['answer', 'serverOnly', 'owner_session'])

      // Yetkisiz ve farklı öğretmen erişimi reddedilir
      for (const routePath of [
        `/api/lessons/${lessonId}/summary`,
        `/api/lessons/${lessonId}/students`,
        `/api/lessons/${lessonId}/students/1002`
      ]) {
        const unauth = await request(ctx.baseUrl, routePath)
        assert.equal(unauth.status, 401)
        assert.equal(unauth.json.code, 'unauthorized')

        const other = await request(ctx.baseUrl, routePath, { cookie: teacherB })
        assert.equal(other.status, 403)
        assert.equal(other.json.code, 'forbidden')
      }
    })
  })

  describe('Bilinmeyen yollar, metotlar ve statik dosya sunumu', () => {
    it('bilinmeyen /api yolunu 404, desteklenmeyen metodu 405 ile döndürür', async () => {
      const notFound = await request(ctx.baseUrl, '/api/bilinmeyen')
      assert.equal(notFound.status, 404)
      assert.equal(notFound.json.code, 'not_found')

      const methodNotAllowed = await request(ctx.baseUrl, '/api/session', { method: 'PUT' })
      assert.equal(methodNotAllowed.status, 405)
      assert.equal(methodNotAllowed.json.code, 'method_not_allowed')
      assert.ok(methodNotAllowed.headers.get('allow'))
    })

    it('statik dosyaları sunar ve path traversal ile gizli dosyaları engeller', async () => {
      const indexGet = await request(ctx.baseUrl, '/')
      assert.equal(indexGet.status, 200)
      assert.match(indexGet.headers.get('content-type') ?? '', /^text\/html/)
      assert.match(indexGet.text, /Tek Tahta/)

      const indexHead = await request(ctx.baseUrl, '/', { method: 'HEAD' })
      assert.equal(indexHead.status, 200)
      assert.equal(indexHead.text, '')
      assert.equal(
        Number(indexHead.headers.get('content-length')),
        Buffer.byteLength(indexGet.text)
      )

      const jsRes = await request(ctx.baseUrl, '/app.js')
      assert.equal(jsRes.status, 200)
      assert.match(jsRes.headers.get('content-type') ?? '', /^text\/javascript/)

      const missing = await request(ctx.baseUrl, '/olmayan.html')
      assert.equal(missing.status, 404)

      for (const badPath of ['/../package.json', '/%2e%2e/package.json', '/.env']) {
        const res = await request(ctx.baseUrl, badPath)
        assert.ok(res.status === 403 || res.status === 404, `${badPath} için 403/404 bekleniyordu, gelen: ${res.status}`)
      }
    })
  })

  describe('Adım 2 — Eksik uçlar ve demo dayanıklılığı', () => {
    it('PATCH /api/lessons/:id taslak dersi günceller, yetki ve durum sınırlarını korur', async () => {
      const teacherA = await createTeacherCookie(ctx.baseUrl)
      const teacherB = await createTeacherCookie(ctx.baseUrl)

      const created = await request(ctx.baseUrl, '/api/lessons', {
        method: 'POST',
        cookie: teacherA,
        body: { text: sample.text }
      })
      assert.equal(created.status, 201)
      const lessonId = created.json.id

      const unauth = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
        method: 'PATCH',
        body: { text: '1/2 + 1/4 = 3/4' }
      })
      assert.equal(unauth.status, 401)
      assert.equal(unauth.json.code, 'unauthorized')

      const forbidden = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
        method: 'PATCH',
        cookie: teacherB,
        body: { text: '1/2 + 1/4 = 3/4' }
      })
      assert.equal(forbidden.status, 403)
      assert.equal(forbidden.json.code, 'forbidden')

      const notFound = await request(ctx.baseUrl, '/api/lessons/olmayan-ders', {
        method: 'PATCH',
        cookie: teacherA,
        body: { text: '1/2 + 1/4 = 3/4' }
      })
      assert.equal(notFound.status, 404)
      assert.equal(notFound.json.code, 'not_found')

      const invalidBody = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
        method: 'PATCH',
        cookie: teacherA,
        body: {}
      })
      assert.equal(invalidBody.status, 400)
      assert.equal(invalidBody.json.code, 'invalid_lesson')

      const updated = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
        method: 'PATCH',
        cookie: teacherA,
        body: {
          text: 'Güncellenmiş: 1/2 + 1/4 = 3/4',
          levels: { basic: 'Yeni temel anlatım: 1/2 + 1/4 = 3/4.' }
        }
      })
      assert.equal(updated.status, 200)
      assert.equal(updated.json.id, lessonId)
      assert.equal(updated.json.text, 'Güncellenmiş: 1/2 + 1/4 = 3/4')
      assert.equal(updated.json.levels.basic, 'Yeni temel anlatım: 1/2 + 1/4 = 3/4.')
      assert.equal(updated.json.levels.standard, created.json.levels.standard)
      assert.equal(updated.json.status, 'draft')

      const published = await request(ctx.baseUrl, `/api/lessons/${lessonId}/publish`, {
        method: 'POST',
        cookie: teacherA
      })
      assert.equal(published.status, 200)

      const alreadyPublished = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
        method: 'PATCH',
        cookie: teacherA,
        body: { text: 'Yayımlandıktan sonra değişiklik' }
      })
      assert.equal(alreadyPublished.status, 409)
      assert.equal(alreadyPublished.json.code, 'already_published')
    })

    it('GET /api/lessons/:id/public herkese açık özet döner ve gizli alan sızdırmaz', async () => {
      const teacher = await createTeacherCookie(ctx.baseUrl)
      const draft = await request(ctx.baseUrl, '/api/lessons', {
        method: 'POST',
        cookie: teacher,
        body: { text: sample.text }
      })
      assert.equal(draft.status, 201)

      const publicDraft = await request(ctx.baseUrl, `/api/lessons/${draft.json.id}/public`)
      assert.equal(publicDraft.status, 200)
      assert.deepEqual(Object.keys(publicDraft.json).sort(), ['id', 'status', 'title'])
      assert.equal(publicDraft.json.id, draft.json.id)
      assert.equal(publicDraft.json.status, 'draft')
      assert.equal(publicDraft.json.title, sample.text)
      assertNoForbiddenKeys(publicDraft.json, [
        'levels', 'text', 'approved_text', 'owner_session', 'answer', 'serverOnly', 'students'
      ])

      const sampled = await request(ctx.baseUrl, '/api/lessons/sample', { method: 'POST', cookie: teacher })
      assert.equal(sampled.status, 201)

      const publicPublished = await request(ctx.baseUrl, `/api/lessons/${sampled.json.id}/public`)
      assert.equal(publicPublished.status, 200)
      assert.equal(publicPublished.json.status, 'published')
      assertNoForbiddenKeys(publicPublished.json, [
        'levels', 'text', 'approved_text', 'owner_session', 'answer', 'serverOnly', 'students'
      ])

      const missing = await request(ctx.baseUrl, '/api/lessons/olmayan-ders/public')
      assert.equal(missing.status, 404)
      assert.equal(missing.json.code, 'not_found')
    })

    it('GET /api/health sağlıklı durumda 200, kapalı DB durumunda sızıntısız 503 döner', async () => {
      const okRes = await request(ctx.baseUrl, '/api/health')
      assert.equal(okRes.status, 200)
      assert.deepEqual(okRes.json, { ok: true })

      ctx.db.close()

      const failRes = await request(ctx.baseUrl, '/api/health')
      assert.equal(failRes.status, 503)
      assert.deepEqual(failRes.json, { ok: false })
    })

    it('oturum çerezinde 12 saatlik Max-Age=43200 ve silmede Max-Age=0 gönderir', async () => {
      const created = await request(ctx.baseUrl, '/api/session', { method: 'POST' })
      assert.equal(created.status, 201)
      const setCookie = created.headers.get('set-cookie') ?? ''
      assert.match(setCookie, /\bMax-Age=43200\b/i)
      const cookie = setCookie.split(';', 1)[0]

      const deleted = await request(ctx.baseUrl, '/api/session', { method: 'DELETE', cookie })
      assert.equal(deleted.status, 200)
      assert.match(deleted.headers.get('set-cookie') ?? '', /\bMax-Age=0\b/i)
    })

    it('createAppServer uzun AI çıkarımı için zaman aşımı ayarlarını uygular', () => {
      assert.equal(ctx.server.requestTimeout, 0)
      assert.equal(ctx.server.headersTimeout, 60_000)
      assert.equal(ctx.server.keepAliveTimeout, 65_000)
    })
  })
})

describe('Ders oluşturmada matematik denetimi ve kaynak etiketi', () => {
  let ctx

  beforeEach(async () => {
    ctx = await startTestServer()
  })

  afterEach(async () => {
    if (ctx) {
      await ctx.cleanup()
      ctx = null
    }
  })

  const lessonCount = () => ctx.db.prepare('SELECT COUNT(*) AS n FROM lessons').get().n

  it('tahtadaki sonuç yanlışsa 422 wrong_result döner ve ders kaydedilmez', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    for (const text of ['1/2 + 1/4 = 2/6', '1/2 + 1/4 = 2/4 + 1/4 = 3/8']) {
      const res = await request(ctx.baseUrl, '/api/lessons', { method: 'POST', cookie, body: { text } })
      assert.equal(res.status, 422, text)
      assert.equal(res.json.code, 'wrong_result')
      assert.match(res.json.error, /sonuç/)
    }
    assert.equal(lessonCount(), 0)
  })

  it('istemciden gelen doğru anlatımlar kabul edilir, kaynak sunucuda "teacher" olur', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    const res = await request(ctx.baseUrl, '/api/lessons', {
      method: 'POST',
      cookie,
      body: { text: sample.text, levels: sample.levels, source: 'sample' }
    })
    assert.equal(res.status, 201)
    assert.equal(res.json.source, 'teacher')
    assert.deepEqual(res.json.levels, sample.levels)
    assert.equal(ctx.db.prepare('SELECT source FROM lessons WHERE id = ?').get(res.json.id).source, 'teacher')
  })

  it('istemciden gelen anlatımda matematik hatası varsa 422 invalid_levels döner ve ders kaydedilmez', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    const wrong = [
      { ...sample.levels, basic: 'Bir bütünü dört parçaya böl. 1/2 + 1/4 = 2/6.' },
      { ...sample.levels, advanced: '1/2 + 1/4 = 3/4 doludur. Geriye 1 - 3/4 = 2/4 kalır.' },
      { ...sample.levels, standard: 'Konuyla ilgisiz bir metin.' },
      { ...sample.levels, advanced: sample.levels.basic }
    ]
    for (const levels of wrong) {
      const res = await request(ctx.baseUrl, '/api/lessons', { method: 'POST', cookie, body: { text: sample.text, levels } })
      assert.equal(res.status, 422, JSON.stringify(levels))
      assert.equal(res.json.code, 'invalid_levels')
    }
    assert.equal(lessonCount(), 0)
  })

  it('istemci anlatım gönderse de tahta metni denetlenir', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    const offTopic = await request(ctx.baseUrl, '/api/lessons', {
      method: 'POST', cookie, body: { text: 'Bugün hava güzel', levels: sample.levels }
    })
    assert.equal(offTopic.status, 422)
    assert.equal(offTopic.json.code, 'no_fraction_sum')
    const wrongBoard = await request(ctx.baseUrl, '/api/lessons', {
      method: 'POST', cookie, body: { text: '1/2 + 1/4 = 2/6', levels: sample.levels }
    })
    assert.equal(wrongBoard.status, 422)
    assert.equal(wrongBoard.json.code, 'wrong_result')
    assert.equal(lessonCount(), 0)
  })

  it('model üretiminde kaynak modelden gelir, istemcinin source alanı yok sayılır', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    const res = await request(ctx.baseUrl, '/api/lessons', {
      method: 'POST', cookie, body: { text: sample.text, source: 'teacher' }
    })
    assert.equal(res.status, 201)
    assert.equal(res.json.source, 'template')
  })

  it('öğrenci numarası sayı olarak gelse de deneme açılır ve teslim edilir', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    const lesson = await request(ctx.baseUrl, '/api/lessons/sample', { method: 'POST', cookie })
    const opened = await request(ctx.baseUrl, `/api/lessons/${lesson.json.id}/attempts`, {
      method: 'POST', body: { studentNo: 1001, name: 'Deneme Öğrenci', level: 'basic' }
    })
    assert.equal(opened.status, 200)
    const submitted = await request(ctx.baseUrl, `/api/attempts/${opened.json.attemptId}/submit`, {
      method: 'POST', body: { studentNo: 1001, answers: { q1: 1, q2: 2, q3: 0 } }
    })
    assert.equal(submitted.status, 200)
    assert.equal(submitted.json.score, 3)
  })
})

describe('PATCH /api/lessons/:id matematik denetimi ve kaynak etiketi', () => {
  let ctx

  beforeEach(async () => {
    ctx = await startTestServer()
  })

  afterEach(async () => {
    if (ctx) {
      await ctx.cleanup()
      ctx = null
    }
  })

  it('hatalı sonuçlu veya konu dışı metinle PATCH yapılırsa 422 döner ve ders değişmez', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    const created = await request(ctx.baseUrl, '/api/lessons', {
      method: 'POST',
      cookie,
      body: { text: sample.text }
    })
    assert.equal(created.status, 201)
    const lessonId = created.json.id

    const wrongResult = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
      method: 'PATCH',
      cookie,
      body: { text: '1/2 + 1/4 = 2/3' }
    })
    assert.equal(wrongResult.status, 422)
    assert.equal(wrongResult.json.code, 'wrong_result')

    const offTopic = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
      method: 'PATCH',
      cookie,
      body: { text: 'Bugün hava çok güzel' }
    })
    assert.equal(offTopic.status, 422)
    assert.equal(offTopic.json.code, 'no_fraction_sum')

    const current = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, { cookie })
    assert.equal(current.status, 200)
    assert.equal(current.json.text, sample.text)
    assert.deepEqual(current.json.levels, created.json.levels)
    assert.equal(current.json.source, created.json.source)
  })

  it('matematiksel olarak yanlış veya uyumsuz anlatımla PATCH yapılırsa 422 invalid_levels döner ve ders değişmez', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    const created = await request(ctx.baseUrl, '/api/lessons', {
      method: 'POST',
      cookie,
      body: { text: sample.text }
    })
    assert.equal(created.status, 201)
    const lessonId = created.json.id

    const badLevels = [
      { basic: 'Bir bütünü dört parçaya böl. 1/2 + 1/4 = 2/6.' },
      { standard: 'Konuyla ilgisiz bir anlatım.' },
      { advanced: created.json.levels.basic }
    ]

    for (const levels of badLevels) {
      const res = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
        method: 'PATCH',
        cookie,
        body: { levels }
      })
      assert.equal(res.status, 422)
      assert.equal(res.json.code, 'invalid_levels')
    }

    const current = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, { cookie })
    assert.equal(current.status, 200)
    assert.equal(current.json.text, sample.text)
    assert.deepEqual(current.json.levels, created.json.levels)
    assert.equal(current.json.source, created.json.source)
  })

  it('yalnızca metin güncellenirse eski source korunur, anlatım güncellenirse source "teacher" olur', async () => {
    const cookie = await createTeacherCookie(ctx.baseUrl)
    const created = await request(ctx.baseUrl, '/api/lessons', {
      method: 'POST',
      cookie,
      body: { text: sample.text }
    })
    assert.equal(created.status, 201)
    assert.equal(created.json.source, 'template')
    const lessonId = created.json.id

    const textOnly = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
      method: 'PATCH',
      cookie,
      body: { text: 'Yeni başlık: 1/2 + 1/4 = 3/4' }
    })
    assert.equal(textOnly.status, 200)
    assert.equal(textOnly.json.text, 'Yeni başlık: 1/2 + 1/4 = 3/4')
    assert.equal(textOnly.json.source, 'template')

    const levelsUpdate = await request(ctx.baseUrl, `/api/lessons/${lessonId}`, {
      method: 'PATCH',
      cookie,
      body: { levels: { basic: 'Öğretmen temel anlatımı: 1/2 + 1/4 = 3/4.' } }
    })
    assert.equal(levelsUpdate.status, 200)
    assert.equal(levelsUpdate.json.levels.basic, 'Öğretmen temel anlatımı: 1/2 + 1/4 = 3/4.')
    assert.equal(levelsUpdate.json.source, 'teacher')
  })
})
