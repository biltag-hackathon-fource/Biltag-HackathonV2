// /api uçları: öğretmen oturumu (HMAC imzalı çerez), güvenli gövde okuma ve
// 14 uç noktanın yönlendirmesi. Yalnızca Node yerleşik modülleri kullanılır.
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import * as defaultAi from './tahta-ai.js'
import { TahtaAiError, areLevelsValid, assertBoardResults, parseOperation } from './tahta-ai.js'
import { MAX_IMAGE_BYTES, TahtaImageError, decodeBase64Image, prepareBoardImage } from './tahta-image.js'
import {
  TahtaDataError,
  createLesson,
  getLesson,
  getPublicLesson,
  getStudentDetail,
  getStudentDetails,
  getSummary,
  listLessons,
  listOfflineResults,
  openAttempt,
  publishLesson,
  saveOfflineResult,
  submitAttempt,
  updateLesson
} from '../database/queries.js'
import { seedSampleLesson } from '../database/seed.js'

export const SESSION_COOKIE_NAME = 'tahta_session'

const JSON_LIMIT = 64 * 1024
const BOARD_JSON_LIMIT = 8 * 1024 * 1024
const RAW_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/octet-stream'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Hata kodu -> [HTTP durumu, Türkçe mesaj]
const ERRORS = {
  invalid_json: [400, 'İstek gövdesi geçerli bir JSON nesnesi değil.'],
  invalid_lesson: [400, 'Ders bilgisi geçersiz.'],
  invalid_level: [400, 'Düzey geçersiz.'],
  invalid_student: [400, 'Öğrenci bilgisi geçersiz.'],
  invalid_answers: [400, 'Cevaplar geçersiz.'],
  invalid_result: [400, 'Sonuç bilgisi geçersiz.'],
  empty_image: [400, 'Görsel boş.'],
  invalid_image: [400, 'Görsel geçersiz.'],
  unauthorized: [401, 'Bu işlem için öğretmen oturumu gerekli.'],
  forbidden: [403, 'Bu işlem için yetkiniz yok.'],
  not_found: [404, 'İstenen kaynak bulunamadı.'],
  method_not_allowed: [405, 'Bu yolda bu HTTP metodu desteklenmiyor.'],
  not_published: [409, 'Ders henüz yayımlanmadı.'],
  incomplete_levels: [409, 'Üç düzey de dolu olmadan ders yayımlanamaz.'],
  student_mismatch: [409, 'Öğrenci numarası ile isim uyuşmuyor.'],
  already_published: [409, 'Yayımlanmış ders düzenlenemez.'],
  image_too_small: [400, 'Görsel çok küçük, okunabilir bir tahta fotoğrafı yükleyin.'],
  image_too_large: [413, 'Görsel çok büyük.'],
  payload_too_large: [413, 'İstek gövdesi çok büyük.'],
  unsupported_image_format: [415, 'Görsel biçimi desteklenmiyor.'],
  mime_mismatch: [415, 'Görselin türü bildirilen türle uyuşmuyor.'],
  unsupported_media_type: [415, 'İçerik türü desteklenmiyor.'],
  no_fraction_sum: [422, 'Metinde kesir toplamı bulunamadı.'],
  conflicting_sums: [422, 'Metindeki toplamlar birbiriyle çelişiyor.'],
  wrong_result: [422, 'Tahtadaki sonuç hatalı görünüyor, metni kontrol edin.'],
  invalid_levels: [422, 'Anlatımlar tahtadaki işlemle uyuşmuyor veya matematiksel hata içeriyor.']
}

class ApiError extends Error {
  constructor(code) {
    super(code)
    this.name = 'ApiError'
    this.code = code
  }
}

const fail = code => { throw new ApiError(code) }

function errorResponse(err) {
  const known = err instanceof ApiError || err instanceof TahtaDataError ||
    err instanceof TahtaAiError || err instanceof TahtaImageError
  const entry = known ? ERRORS[err.code] : undefined
  if (!entry) return { status: 500, body: { code: 'internal_error', error: 'Sunucu hatası oluştu.' } }
  return { status: entry[0], body: { code: err.code, error: entry[1] } }
}

function send(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders
  })
  res.end(payload)
}

// ---- Oturum ----

function sign(sessionId, secret) {
  return createHmac('sha256', secret).update(sessionId).digest('base64url')
}

function readCookie(req, name) {
  const header = req.headers.cookie
  if (typeof header !== 'string') return null
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return null
}

// Geçerli imzalıysa oturum kimliğini, değilse null döner.
function verifySession(req, secret) {
  const raw = readCookie(req, SESSION_COOKIE_NAME)
  if (!raw) return null
  const parts = raw.split('.')
  if (parts.length !== 2) return null
  const [sessionId, signature] = parts
  if (!sessionId || !UUID.test(sessionId) || !signature) return null
  const expected = Buffer.from(sign(sessionId, secret))
  const actual = Buffer.from(signature)
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null
  return sessionId
}

// ---- Gövde okuma ----

function readBuffer(req, limit, tooLargeCode) {
  const declared = Number(req.headers['content-length'])
  let exceeded = Number.isFinite(declared) && declared > limit
  if (req.readableEnded) {
    return exceeded ? Promise.reject(new ApiError(tooLargeCode)) : Promise.resolve(Buffer.alloc(0))
  }
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    const cleanup = () => {
      req.off('data', onData)
      req.off('end', onEnd)
      req.off('error', onError)
    }
    const onData = chunk => {
      if (exceeded) return
      total += chunk.length
      if (total > limit) {
        exceeded = true
        chunks.length = 0
        return
      }
      chunks.push(chunk)
    }
    const onEnd = () => {
      cleanup()
      if (exceeded) reject(new ApiError(tooLargeCode))
      else resolve(Buffer.concat(chunks))
    }
    const onError = err => { cleanup(); reject(err) }
    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
    if (exceeded) req.resume()
  })
}

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

async function readJson(req, { limit = JSON_LIMIT, optional = false } = {}) {
  const text = (await readBuffer(req, limit, 'payload_too_large')).toString('utf8')
  if (optional && text.trim() === '') return {}
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    fail('invalid_json')
  }
  if (!isPlainObject(parsed)) fail('invalid_json')
  return parsed
}

// Tahta metnini generateLevels ile aynı sırayla denetler: no_fraction_sum,
// conflicting_sums ve wrong_result aynı koşullarda döner.
function defaultCheckBoardText(text) {
  let op
  try {
    op = parseOperation(text)
  } catch (error) {
    if (error?.code === 'conflicting_sums') assertBoardResults(text)
    throw error
  }
  assertBoardResults(text)
  return op
}

const LEVELS = ['basic', 'standard', 'advanced']

function mediaType(req) {
  const header = req.headers['content-type']
  return typeof header === 'string' ? header.split(';', 1)[0].trim().toLowerCase() : ''
}

// ---- Yönlendirici ----

export function createApiHandler({ db, sessionSecret, ai } = {}) {
  if (!db) throw new TypeError('createApiHandler: db zorunludur')
  const secret = sessionSecret || process.env.TAHTA_SESSION_SECRET || randomBytes(32)
  const readBoard = ai?.readBoard ?? defaultAi.readBoard
  const generateLevels = ai?.generateLevels ?? defaultAi.generateLevels
  const checkBoardText = ai?.checkBoardText ?? defaultCheckBoardText

  const teacher = req => verifySession(req, secret) ?? fail('unauthorized')
  const decode = (value, code) => {
    try {
      return decodeURIComponent(value)
    } catch {
      return fail(code)
    }
  }
  const ok = (res, body, status = 200) => send(res, status, body)

  const routes = []
  const route = (pattern, handlers) => routes.push({ pattern: pattern.split('/'), handlers })

  route('session', {
    GET: (req, res) => ok(res, { active: verifySession(req, secret) !== null }),
    POST: (req, res) => {
      if (verifySession(req, secret)) return ok(res, { active: true })
      const id = randomUUID()
      const token = `${id}.${sign(id, secret)}`
      send(res, 201, { active: true }, {
        'Set-Cookie': `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`
      })
    },
    DELETE: (req, res) => send(res, 200, { active: false }, {
      'Set-Cookie': `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
    })
  })

  route('board/read', {
    POST: async (req, res) => {
      teacher(req)
      const type = mediaType(req)
      let image
      if (type === 'application/json') {
        const body = await readJson(req, { limit: BOARD_JSON_LIMIT })
        const decoded = decodeBase64Image(body.image, { declaredMimeType: body.mimeType ?? null })
        image = await prepareBoardImage(decoded.bytes, { declaredMimeType: decoded.mimeType })
      } else if (RAW_IMAGE_TYPES.has(type)) {
        const raw = await readBuffer(req, MAX_IMAGE_BYTES, 'image_too_large')
        image = await prepareBoardImage(raw, { declaredMimeType: type })
      } else {
        fail('unsupported_media_type')
      }
      const board = await readBoard({ bytes: image.bytes, mimeType: image.mimeType })
      ok(res, {
        text: typeof board?.text === 'string' ? board.text : '',
        needsReview: Boolean(board?.needsReview),
        mimeType: image.mimeType,
        byteLength: image.byteLength,
        width: image.width,
        height: image.height
      })
    }
  })

  // Statik "sample" yolu, ":id" yolundan önce tanımlanır.
  route('lessons/sample', {
    POST: async (req, res) => {
      const ownerSession = teacher(req)
      await readJson(req, { optional: true })
      const seeded = seedSampleLesson(db, { ownerSession })
      const full = getLesson(db, { lessonId: seeded.id, ownerSession })
      ok(res, { id: full.id, text: full.text, levels: full.levels, source: 'sample', status: 'published' }, 201)
    }
  })

  route('lessons', {
    GET: (req, res) => ok(res, { lessons: listLessons(db, { ownerSession: teacher(req) }) }),
    POST: async (req, res) => {
      const ownerSession = teacher(req)
      const body = await readJson(req)
      if (typeof body.text !== 'string' || body.text.trim() === '') fail('invalid_lesson')
      // Kaynak etiketi istemciden alınmaz: "sample" yalnızca gerçek hazır örnekte görünür.
      let { levels } = body
      let source
      if (levels === undefined) {
        const generated = await generateLevels(body.text)
        levels = generated.levels
        source = generated.source ?? null
      } else {
        // İstemcinin gönderdiği anlatımlar da tahta metni ve matematik denetiminden geçer.
        if (!isPlainObject(levels) ||
          !LEVELS.every(l => typeof levels[l] === 'string' && levels[l].trim().length > 0)) fail('invalid_lesson')
        const op = checkBoardText(body.text)
        if (!areLevelsValid(levels, op)) fail('invalid_levels')
        source = 'teacher'
      }
      const created = createLesson(db, { ownerSession, text: body.text, levels, source })
      ok(res, { id: created.id, text: body.text, levels: created.levels, source: created.source, status: 'draft' }, 201)
    }
  })

  route('lessons/:id', {
    GET: (req, res, p) => {
      const ownerSession = teacher(req)
      ok(res, getLesson(db, { lessonId: decode(p.id, 'invalid_lesson'), ownerSession }))
    },
    PATCH: async (req, res, p) => {
      const ownerSession = teacher(req)
      const body = await readJson(req)
      const lessonId = decode(p.id, 'invalid_lesson')
      const current = getLesson(db, { lessonId, ownerSession })
      if (current.status !== 'draft') fail('already_published')
      if (body.text === undefined && body.levels === undefined) fail('invalid_lesson')
      if (body.text !== undefined && (typeof body.text !== 'string' || body.text.trim().length === 0)) {
        fail('invalid_lesson')
      }
      const mergedLevels = { ...current.levels }
      if (body.levels !== undefined) {
        if (!isPlainObject(body.levels)) fail('invalid_lesson')
        const given = LEVELS.filter(l => body.levels[l] !== undefined)
        if (given.length === 0 || given.some(l => typeof body.levels[l] !== 'string')) fail('invalid_lesson')
        for (const l of given) mergedLevels[l] = body.levels[l]
      }
      const mergedText = body.text !== undefined ? body.text : current.text
      const op = checkBoardText(mergedText)
      if (!areLevelsValid(mergedLevels, op)) fail('invalid_levels')
      const u = updateLesson(db, {
        lessonId,
        ownerSession,
        text: body.text,
        levels: body.levels,
        source: body.levels !== undefined ? 'teacher' : undefined
      })
      ok(res, { id: u.id, text: u.text, levels: u.levels, source: u.source, status: u.status })
    }
  })

  route('lessons/:id/public', {
    GET: (req, res, p) => ok(res, getPublicLesson(db, { lessonId: decode(p.id, 'invalid_lesson') }))
  })

  route('health', {
    GET: (req, res) => {
      try {
        db.prepare('SELECT 1 AS ok').get()
      } catch {
        return send(res, 503, { ok: false })
      }
      send(res, 200, { ok: true })
    }
  })

  route('lessons/:id/publish', {
    POST: async (req, res, p) => {
      const ownerSession = teacher(req)
      await readJson(req, { optional: true })
      const published = publishLesson(db, { lessonId: decode(p.id, 'invalid_lesson'), ownerSession })
      ok(res, { id: published.id, status: 'published', levels: published.levels })
    }
  })

  route('lessons/:id/attempts', {
    POST: async (req, res, p) => {
      const body = await readJson(req)
      const lessonId = decode(p.id, 'invalid_lesson')
      const { studentNo, name, level } = body
      const r = openAttempt(db, { lessonId, studentNo, name, level })
      ok(res, { attemptId: r.attemptId, level: r.level, material: r.material, questions: r.questions, result: r.result })
    }
  })

  route('attempts/:id/submit', {
    POST: async (req, res, p) => {
      const body = await readJson(req)
      const attemptId = decode(p.id, 'invalid_answers')
      const r = submitAttempt(db, { attemptId, studentNo: body.studentNo, answers: body.answers })
      ok(res, { score: r.score, total: r.total, support: r.support })
    }
  })

  route('offline-results', {
    POST: async (req, res) => {
      const r = saveOfflineResult(db, await readJson(req))
      ok(res, r, r.stored ? 201 : 200)
    },
    GET: (req, res) => {
      teacher(req)
      ok(res, { results: listOfflineResults(db) })
    }
  })

  route('lessons/:id/summary', {
    GET: (req, res, p) => {
      const ownerSession = teacher(req)
      const r = getSummary(db, { lessonId: decode(p.id, 'invalid_lesson'), ownerSession })
      ok(res, {
        completed: r.completed,
        objectives: r.objectives,
        students: r.students,
        recommendation: r.recommendation,
        message: r.message
      })
    }
  })

  route('lessons/:id/students', {
    GET: (req, res, p) => {
      const ownerSession = teacher(req)
      ok(res, getStudentDetails(db, { lessonId: decode(p.id, 'invalid_lesson'), ownerSession }))
    }
  })

  route('lessons/:id/students/:studentNo', {
    GET: (req, res, p) => {
      const ownerSession = teacher(req)
      ok(res, getStudentDetail(db, {
        lessonId: decode(p.id, 'invalid_lesson'),
        studentNo: decode(p.studentNo, 'invalid_student'),
        ownerSession
      }))
    }
  })

  function match(segments) {
    for (const { pattern, handlers } of routes) {
      if (pattern.length !== segments.length) continue
      const params = {}
      const hit = pattern.every((part, i) => {
        if (part.startsWith(':')) {
          if (segments[i] === '') return false
          params[part.slice(1)] = segments[i]
          return true
        }
        return part === segments[i]
      })
      if (hit) return { handlers, params }
    }
    return null
  }

  return async function handleApi(req, res) {
    const rawPath = String(req.url ?? '').split(/[?#]/, 1)[0]
    if (!/^\/api(\/|$)/.test(rawPath)) return false
    try {
      const found = match(rawPath.slice(5).split('/'))
      if (!found) fail('not_found')
      const handler = found.handlers[req.method]
      if (!handler) {
        const [status, error] = ERRORS.method_not_allowed
        send(res, status, { code: 'method_not_allowed', error }, { Allow: Object.keys(found.handlers).join(', ') })
        return true
      }
      await handler(req, res, found.params)
    } catch (err) {
      const { status, body } = errorResponse(err)
      if (res.headersSent) {
        res.end()
      } else {
        send(res, status, body)
      }
    }
    return true
  }
}
