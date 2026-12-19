export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export const SUPPORTED_MIME_TYPES = Object.freeze([
  'image/png',
  'image/jpeg',
  'image/webp'
])

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_MAGIC = [0xff, 0xd8, 0xff]
const RIFF_MAGIC = [0x52, 0x49, 0x46, 0x46]
const WEBP_MAGIC = [0x57, 0x45, 0x42, 0x50]
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

export class TahtaImageError extends Error {
  constructor(code, message = code) {
    super(message)
    this.name = 'TahtaImageError'
    this.code = code
  }
}

function hasMagicAt(bytes, magic, offset = 0) {
  if (bytes.byteLength < offset + magic.length) return false
  for (let i = 0; i < magic.length; i++) {
    if (bytes[offset + i] !== magic[i]) return false
  }
  return true
}

function normalizeMimeType(mimeType) {
  if (typeof mimeType !== 'string') return null
  const normalized = mimeType.split(';', 1)[0].trim().toLowerCase()
  if (!normalized || normalized === 'application/octet-stream') return null
  if (normalized === 'image/jpg') return 'image/jpeg'
  return normalized
}

export function detectMimeType(bytes) {
  if (!(bytes instanceof Uint8Array)) return null
  if (hasMagicAt(bytes, PNG_MAGIC, 0)) return 'image/png'
  if (hasMagicAt(bytes, JPEG_MAGIC, 0)) return 'image/jpeg'
  if (bytes.byteLength >= 12 && hasMagicAt(bytes, RIFF_MAGIC, 0) && hasMagicAt(bytes, WEBP_MAGIC, 8)) {
    return 'image/webp'
  }
  return null
}

export function validateImage(bytes, { declaredMimeType = null, maxBytes = MAX_IMAGE_BYTES } = {}) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TahtaImageError('invalid_image')
  }
  if (bytes.byteLength === 0) {
    throw new TahtaImageError('empty_image')
  }
  if (bytes.byteLength > maxBytes) {
    throw new TahtaImageError('image_too_large')
  }

  const mimeType = detectMimeType(bytes)
  if (!mimeType) {
    throw new TahtaImageError('unsupported_image_format')
  }

  const normalizedDeclared = normalizeMimeType(declaredMimeType)
  if (normalizedDeclared && normalizedDeclared !== mimeType) {
    throw new TahtaImageError('mime_mismatch')
  }

  const buffer = Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  return {
    bytes: buffer,
    mimeType,
    byteLength: buffer.byteLength
  }
}

export function decodeBase64Image(input, { declaredMimeType = null, maxBytes = MAX_IMAGE_BYTES } = {}) {
  if (typeof input !== 'string') {
    throw new TahtaImageError('invalid_image')
  }

  const trimmed = input.trim()
  if (trimmed.length === 0) {
    throw new TahtaImageError('empty_image')
  }

  let payload = trimmed
  let dataUrlMime = null

  if (/^data:/i.test(trimmed)) {
    const commaIndex = trimmed.indexOf(',')
    if (commaIndex === -1) {
      throw new TahtaImageError('invalid_image')
    }
    const meta = trimmed.slice(5, commaIndex)
    if (!/;base64$/i.test(meta)) {
      throw new TahtaImageError('invalid_image')
    }
    dataUrlMime = normalizeMimeType(meta.slice(0, -';base64'.length))
    payload = trimmed.slice(commaIndex + 1)
  }

  const normalizedDeclared = normalizeMimeType(declaredMimeType)
  if (normalizedDeclared && dataUrlMime && normalizedDeclared !== dataUrlMime) {
    throw new TahtaImageError('mime_mismatch')
  }

  const cleaned = payload.replace(/\s+/g, '')
  if (cleaned.length === 0) {
    throw new TahtaImageError('empty_image')
  }

  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4) - padding
  if (estimatedBytes > maxBytes) {
    throw new TahtaImageError('image_too_large')
  }

  if (cleaned.length % 4 !== 0 || !BASE64_PATTERN.test(cleaned)) {
    throw new TahtaImageError('invalid_image')
  }

  const bytes = Buffer.from(cleaned, 'base64')
  return validateImage(bytes, {
    declaredMimeType: normalizedDeclared ?? dataUrlMime,
    maxBytes
  })
}
