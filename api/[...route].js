import { Readable } from 'node:stream';
import { openDatabase } from '../database/store.js';
import { createApiHandler } from '../backend/tahta-routes.js';

let cachedHandler = null;

function getApiHandler() {
  if (!cachedHandler) {
    const dbPath = process.env.TAHTA_DB_PATH || '/tmp/tahta.db';
    const db = openDatabase(dbPath);
    cachedHandler = createApiHandler({ db });
  }
  return cachedHandler;
}

function normalizeRequest(req) {
  const rawUrl = String(req.url ?? '/');
  if (!/^\/api(\/|$)/.test(rawUrl.split(/[?#]/, 1)[0])) {
    req.url = `/api${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
  }

  // Vercel bazı durumlarda gövdeyi önceden ayrıştırıp stream'i tüketebilir.
  if ((req.readableEnded || req.complete) && req.body !== undefined && req.body !== null) {
    let payload;
    if (Buffer.isBuffer(req.body)) {
      payload = req.body;
    } else if (typeof req.body === 'string') {
      payload = Buffer.from(req.body, 'utf8');
    } else {
      payload = Buffer.from(JSON.stringify(req.body), 'utf8');
    }

    const wrapped = Readable.from([payload]);
    wrapped.url = req.url;
    wrapped.method = req.method;
    wrapped.headers = req.headers;
    return wrapped;
  }

  return req;
}

export default async function handler(req, res) {
  const handleApi = getApiHandler();
  const normalizedReq = normalizeRequest(req);
  const handled = await handleApi(normalizedReq, res);

  if (!handled && !res.headersSent) {
    const body = JSON.stringify({
      code: 'not_found',
      error: 'İstenen kaynak bulunamadı.'
    });
    res.writeHead(404, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(body)
    });
    res.end(body);
  }
}
