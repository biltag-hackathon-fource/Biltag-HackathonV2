import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDatabase } from '../database/store.js'
import { createApiHandler } from './tahta-routes.js'

const DEFAULT_FRONTEND_DIR = fileURLToPath(new URL('../frontend', import.meta.url))

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
})

function sendText(res, statusCode, message, extraHeaders = {}) {
  const body = Buffer.from(message, 'utf8')
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.byteLength,
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  })
  res.end(body)
}

function isInsideRoot(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

async function resolveStaticFile(rootDir, decodedPath) {
  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '')
  const candidate = path.resolve(rootDir, relativePath)
  if (!isInsideRoot(rootDir, candidate)) return null

  const candidates = [candidate]
  if (path.extname(candidate) === '') {
    candidates.push(`${candidate}.html`)
  }

  for (const filePath of candidates) {
    if (!isInsideRoot(rootDir, filePath)) continue
    try {
      const info = await stat(filePath)
      if (info.isFile()) return filePath
      if (info.isDirectory()) {
        const indexPath = path.join(filePath, 'index.html')
        if (isInsideRoot(rootDir, indexPath)) {
          const indexInfo = await stat(indexPath)
          if (indexInfo.isFile()) return indexPath
        }
      }
    } catch {
      // try next candidate
    }
  }

  return null
}

async function serveStatic(req, res, rootDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' })
    return
  }

  const rawPath = (req.url ?? '/').split('?', 1)[0]
  let decodedPath
  try {
    decodedPath = decodeURIComponent(rawPath)
  } catch {
    sendText(res, 400, 'Bad Request')
    return
  }

  if (decodedPath.includes('\0') || decodedPath.includes('\\')) {
    sendText(res, 403, 'Forbidden')
    return
  }

  const segments = decodedPath.split('/').filter(Boolean)
  if (segments.some(segment => segment === '..' || segment === '.' || segment.startsWith('.'))) {
    sendText(res, 403, 'Forbidden')
    return
  }

  const filePath = await resolveStaticFile(rootDir, decodedPath)
  if (!filePath) {
    sendText(res, 404, 'Not Found')
    return
  }

  const ext = path.extname(filePath).toLowerCase()
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream'
  const body = await readFile(filePath)

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': body.byteLength,
    'X-Content-Type-Options': 'nosniff'
  })

  if (req.method === 'HEAD') {
    res.end()
  } else {
    res.end(body)
  }
}

export function createAppServer({ db, dbPath, sessionSecret, frontendDir, ai } = {}) {
  const ownsDb = !db
  const database = db ?? openDatabase(dbPath ?? process.env.TAHTA_DB_PATH ?? './tahta.db')
  const handleApi = createApiHandler({ db: database, sessionSecret, ai })
  const staticRoot = path.resolve(
    frontendDir instanceof URL ? fileURLToPath(frontendDir) : (frontendDir ?? DEFAULT_FRONTEND_DIR)
  )

  const server = createServer(async (req, res) => {
    try {
      const handled = await handleApi(req, res)
      if (handled) return
      await serveStatic(req, res, staticRoot)
    } catch {
      if (!res.headersSent) {
        sendText(res, 500, 'Internal Server Error')
      } else if (!res.writableEnded) {
        res.end()
      }
    }
  })

  server.requestTimeout = 0
  server.headersTimeout = 60_000
  server.keepAliveTimeout = 65_000
  server.db = database

  if (ownsDb) {
    server.on('close', () => {
      try {
        database.close()
      } catch {
        // already closed
      }
    })
  }

  return server
}

const isMainModule =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMainModule) {
  const port = Number(process.env.PORT) || 3000
  const host = process.env.HOST || '0.0.0.0'
  const server = createAppServer()

  let shuttingDown = false
  const shutdown = () => {
    if (shuttingDown) return
    shuttingDown = true
    server.close(() => {
      process.exit(0)
    })
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  server.listen(port, host, () => {
    const addr = server.address()
    const boundPort = typeof addr === 'object' && addr ? addr.port : port
    console.log(`Tek Tahta server listening on http://${host}:${boundPort}`)
  })
}
