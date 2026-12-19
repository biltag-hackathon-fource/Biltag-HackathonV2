import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'

import {
  MAX_IMAGE_BYTES,
  MIN_IMAGE_DIMENSION,
  MAX_IMAGE_DIMENSION,
  TARGET_MAX_EDGE,
  SUPPORTED_MIME_TYPES,
  TahtaImageError,
  detectMimeType,
  validateImage,
  decodeBase64Image,
  prepareBoardImage
} from '../backend/tahta-image.js'

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, // RIFF
  0x24, 0x00, 0x00, 0x00, // chunk size
  0x57, 0x45, 0x42, 0x50, // WEBP
  0x56, 0x50, 0x38, 0x20  // VP8
])

const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
const HTML_BYTES = Buffer.from('<!doctype html><html><body>hi</body></html>')
const PDF_BYTES = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj')
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;')

function assertImageError(fn, expectedCode) {
  assert.throws(fn, err => {
    assert.ok(err instanceof TahtaImageError)
    assert.ok(err instanceof Error)
    assert.equal(err.name, 'TahtaImageError')
    assert.equal(err.code, expectedCode)
    return true
  })
}

describe('tahta-image constants & error', () => {
  it('exports MAX_IMAGE_BYTES as 5 MB and frozen SUPPORTED_MIME_TYPES', () => {
    assert.equal(MAX_IMAGE_BYTES, 5 * 1024 * 1024)
    assert.deepEqual(SUPPORTED_MIME_TYPES, ['image/png', 'image/jpeg', 'image/webp'])
    assert.equal(Object.isFrozen(SUPPORTED_MIME_TYPES), true)
  })

  it('constructs TahtaImageError with name and code', () => {
    const err = new TahtaImageError('empty_image')
    assert.ok(err instanceof Error)
    assert.equal(err.name, 'TahtaImageError')
    assert.equal(err.code, 'empty_image')
  })
})

describe('detectMimeType', () => {
  it('detects PNG, JPEG and WebP magic bytes', () => {
    assert.equal(detectMimeType(PNG_BYTES), 'image/png')
    assert.equal(detectMimeType(JPEG_BYTES), 'image/jpeg')
    assert.equal(detectMimeType(WEBP_BYTES), 'image/webp')
  })

  it('supports Uint8Array views with non-zero byteOffset', () => {
    const padded = Buffer.concat([Buffer.from([0x00, 0x01, 0x02]), PNG_BYTES])
    const view = new Uint8Array(padded.buffer, padded.byteOffset + 3, PNG_BYTES.length)
    assert.equal(detectMimeType(view), 'image/png')
  })

  it('returns null for truncated headers, unsupported formats and non-binary inputs', () => {
    assert.equal(detectMimeType(PNG_BYTES.subarray(0, 7)), null)
    assert.equal(detectMimeType(JPEG_BYTES.subarray(0, 2)), null)
    assert.equal(detectMimeType(WEBP_BYTES.subarray(0, 11)), null)
    assert.equal(detectMimeType(Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ')), null)

    assert.equal(detectMimeType(SVG_BYTES), null)
    assert.equal(detectMimeType(HTML_BYTES), null)
    assert.equal(detectMimeType(PDF_BYTES), null)
    assert.equal(detectMimeType(GIF_BYTES), null)

    assert.equal(detectMimeType(null), null)
    assert.equal(detectMimeType('png'), null)
  })
})

describe('validateImage', () => {
  it('validates PNG, JPEG and WebP buffers and returns Buffer + metadata', () => {
    for (const [sample, expectedMime] of [
      [PNG_BYTES, 'image/png'],
      [JPEG_BYTES, 'image/jpeg'],
      [WEBP_BYTES, 'image/webp']
    ]) {
      const result = validateImage(sample)
      assert.ok(Buffer.isBuffer(result.bytes))
      assert.equal(result.mimeType, expectedMime)
      assert.equal(result.byteLength, sample.byteLength)
      assert.deepEqual(result.bytes, sample)
    }
  })

  it('converts Uint8Array slice to Buffer accurately', () => {
    const padded = Buffer.concat([Buffer.from([0xaa, 0xbb]), JPEG_BYTES, Buffer.from([0xcc])])
    const view = new Uint8Array(padded.buffer, padded.byteOffset + 2, JPEG_BYTES.length)
    const result = validateImage(view)
    assert.ok(Buffer.isBuffer(result.bytes))
    assert.equal(result.mimeType, 'image/jpeg')
    assert.equal(result.byteLength, JPEG_BYTES.length)
    assert.deepEqual(result.bytes, JPEG_BYTES)
  })

  it('rejects non-Uint8Array inputs with invalid_image', () => {
    assertImageError(() => validateImage(null), 'invalid_image')
    assertImageError(() => validateImage(undefined), 'invalid_image')
    assertImageError(() => validateImage('not-bytes'), 'invalid_image')
    assertImageError(() => validateImage([0x89, 0x50]), 'invalid_image')
  })

  it('rejects empty buffers with empty_image', () => {
    assertImageError(() => validateImage(Buffer.alloc(0)), 'empty_image')
    assertImageError(() => validateImage(new Uint8Array(0)), 'empty_image')
  })

  it('enforces maxBytes limit (5 MB default and custom)', () => {
    const exactMax = Buffer.alloc(MAX_IMAGE_BYTES)
    PNG_BYTES.copy(exactMax)
    const ok = validateImage(exactMax)
    assert.equal(ok.byteLength, MAX_IMAGE_BYTES)
    assert.equal(ok.mimeType, 'image/png')

    const tooLarge = Buffer.alloc(MAX_IMAGE_BYTES + 1)
    PNG_BYTES.copy(tooLarge)
    assertImageError(() => validateImage(tooLarge), 'image_too_large')

    assertImageError(() => validateImage(PNG_BYTES, { maxBytes: PNG_BYTES.length - 1 }), 'image_too_large')
  })

  it('rejects SVG, HTML, PDF and GIF with unsupported_image_format', () => {
    assertImageError(() => validateImage(SVG_BYTES), 'unsupported_image_format')
    assertImageError(() => validateImage(HTML_BYTES), 'unsupported_image_format')
    assertImageError(() => validateImage(PDF_BYTES), 'unsupported_image_format')
    assertImageError(() => validateImage(GIF_BYTES), 'unsupported_image_format')
  })

  it('handles declaredMimeType normalization, octet-stream and mismatch', () => {
    assert.equal(
      validateImage(PNG_BYTES, { declaredMimeType: ' IMAGE/PNG ; charset=utf-8 ' }).mimeType,
      'image/png'
    )
    assert.equal(
      validateImage(JPEG_BYTES, { declaredMimeType: 'image/jpg' }).mimeType,
      'image/jpeg'
    )
    assert.equal(
      validateImage(WEBP_BYTES, { declaredMimeType: 'application/octet-stream' }).mimeType,
      'image/webp'
    )

    assertImageError(
      () => validateImage(PNG_BYTES, { declaredMimeType: 'image/jpeg' }),
      'mime_mismatch'
    )
    assertImageError(
      () => validateImage(PNG_BYTES, { declaredMimeType: 'image/jpg' }),
      'mime_mismatch'
    )
    assertImageError(
      () => validateImage(JPEG_BYTES, { declaredMimeType: 'image/webp' }),
      'mime_mismatch'
    )
  })
})

describe('decodeBase64Image', () => {
  it('decodes raw Base64 strings including whitespace', () => {
    const b64 = PNG_BYTES.toString('base64')
    const spaced = `  ${b64.slice(0, 8)}\n  ${b64.slice(8)}  `
    const result = decodeBase64Image(spaced)
    assert.equal(result.mimeType, 'image/png')
    assert.equal(result.byteLength, PNG_BYTES.length)
    assert.deepEqual(result.bytes, PNG_BYTES)
  })

  it('decodes valid Data URLs for PNG, JPEG (including image/jpg) and WebP', () => {
    const pngUrl = `data:image/png;base64,${PNG_BYTES.toString('base64')}`
    const jpgUrl = `data:image/jpg;base64,${JPEG_BYTES.toString('base64')}`
    const webpUrl = `data:image/webp;charset=utf-8;base64,${WEBP_BYTES.toString('base64')}`

    assert.equal(decodeBase64Image(pngUrl).mimeType, 'image/png')
    assert.equal(decodeBase64Image(jpgUrl, { declaredMimeType: 'image/jpeg' }).mimeType, 'image/jpeg')
    assert.equal(
      decodeBase64Image(webpUrl, { declaredMimeType: 'application/octet-stream' }).mimeType,
      'image/webp'
    )
  })

  it('rejects non-string and empty inputs', () => {
    assertImageError(() => decodeBase64Image(null), 'invalid_image')
    assertImageError(() => decodeBase64Image(123), 'invalid_image')
    assertImageError(() => decodeBase64Image(''), 'empty_image')
    assertImageError(() => decodeBase64Image('   \n\t  '), 'empty_image')
    assertImageError(() => decodeBase64Image('data:image/png;base64,   '), 'empty_image')
  })

  it('rejects malformed Data URLs without ;base64, or comma', () => {
    assertImageError(() => decodeBase64Image('data:image/png;base64'), 'invalid_image')
    assertImageError(() => decodeBase64Image(`data:image/png,${PNG_BYTES.toString('base64')}`), 'invalid_image')
    assertImageError(() => decodeBase64Image('data:text/plain,hello'), 'invalid_image')
  })

  it('rejects MIME mismatches between declaredMimeType, Data URL and magic bytes', () => {
    const pngUrl = `data:image/png;base64,${PNG_BYTES.toString('base64')}`
    assertImageError(
      () => decodeBase64Image(pngUrl, { declaredMimeType: 'image/jpeg' }),
      'mime_mismatch'
    )

    const lyingUrl = `data:image/jpeg;base64,${PNG_BYTES.toString('base64')}`
    assertImageError(() => decodeBase64Image(lyingUrl), 'mime_mismatch')
  })

  it('rejects invalid Base64 characters or non-multiple-of-4 lengths', () => {
    assertImageError(() => decodeBase64Image('abc'), 'invalid_image')
    assertImageError(() => decodeBase64Image('!!!!'), 'invalid_image')
    assertImageError(() => decodeBase64Image('AA=A'), 'invalid_image')
    assertImageError(() => decodeBase64Image('===='), 'invalid_image')
  })

  it('rejects oversized Base64 payloads before decoding and allows exact maxBytes', () => {
    const ok = decodeBase64Image(PNG_BYTES.toString('base64'), { maxBytes: PNG_BYTES.length })
    assert.equal(ok.byteLength, PNG_BYTES.length)

    assertImageError(
      () => decodeBase64Image(PNG_BYTES.toString('base64'), { maxBytes: PNG_BYTES.length - 1 }),
      'image_too_large'
    )

    const overMax = Buffer.alloc(MAX_IMAGE_BYTES + 1)
    PNG_BYTES.copy(overMax)
    assertImageError(() => decodeBase64Image(overMax.toString('base64')), 'image_too_large')
  })

  it('rejects unsupported formats encoded in Base64 / Data URL', () => {
    assertImageError(() => decodeBase64Image(SVG_BYTES.toString('base64')), 'unsupported_image_format')
    assertImageError(
      () => decodeBase64Image(`data:image/png;base64,${HTML_BYTES.toString('base64')}`),
      'unsupported_image_format'
    )
    assertImageError(() => decodeBase64Image(PDF_BYTES.toString('base64')), 'unsupported_image_format')
    assertImageError(() => decodeBase64Image(GIF_BYTES.toString('base64')), 'unsupported_image_format')
  })
})

async function assertRejectsImageError(promise, expectedCode) {
  await assert.rejects(promise, err => {
    assert.ok(err instanceof TahtaImageError)
    assert.ok(err instanceof Error)
    assert.equal(err.name, 'TahtaImageError')
    assert.equal(err.code, expectedCode)
    return true
  })
}

function createSampleRgbSharp(width, height) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 245, g: 242, b: 235 }
    }
  })
}

describe('prepareBoardImage', () => {
  it('exports dimension and target edge constants', () => {
    assert.equal(MIN_IMAGE_DIMENSION, 64)
    assert.equal(MAX_IMAGE_DIMENSION, 8000)
    assert.equal(TARGET_MAX_EDGE, 1600)
  })

  it('preprocesses valid RGB PNG, JPEG and WebP into 3-channel sRGB JPEG', async () => {
    const pngBuf = await createSampleRgbSharp(200, 120).png().toBuffer()
    const jpegBuf = await createSampleRgbSharp(200, 120).jpeg().toBuffer()
    const webpBuf = await createSampleRgbSharp(200, 120).webp().toBuffer()

    for (const [input, expectedOriginalMime] of [
      [pngBuf, 'image/png'],
      [jpegBuf, 'image/jpeg'],
      [webpBuf, 'image/webp']
    ]) {
      const result = await prepareBoardImage(input, { declaredMimeType: expectedOriginalMime })
      assert.ok(Buffer.isBuffer(result.bytes))
      assert.equal(result.mimeType, 'image/jpeg')
      assert.equal(result.byteLength, result.bytes.byteLength)
      assert.equal(result.width, 200)
      assert.equal(result.height, 120)
      assert.equal(result.originalMimeType, expectedOriginalMime)
      assert.equal(result.preprocessed, true)
      assert.equal(detectMimeType(result.bytes), 'image/jpeg')

      const outMeta = await sharp(result.bytes).metadata()
      assert.equal(outMeta.channels, 3)
      assert.equal(outMeta.space, 'srgb')
    }
  })

  it('auto-rotates EXIF orientation 6 (300x150 -> 150x300) and strips EXIF metadata', async () => {
    const orientedJpeg = await createSampleRgbSharp(300, 150)
      .withMetadata({
        orientation: 6,
        exif: {
          IFD0: { Make: 'TestCam', Model: 'BoardPhone' }
        }
      })
      .jpeg()
      .toBuffer()

    const beforeMeta = await sharp(orientedJpeg).metadata()
    assert.equal(beforeMeta.orientation, 6)
    assert.ok(beforeMeta.exif)

    const result = await prepareBoardImage(orientedJpeg)
    assert.equal(result.width, 150)
    assert.equal(result.height, 300)
    assert.equal(result.mimeType, 'image/jpeg')
    assert.equal(result.preprocessed, true)

    const afterMeta = await sharp(result.bytes).metadata()
    assert.equal(afterMeta.width, 150)
    assert.equal(afterMeta.height, 300)
    assert.equal(afterMeta.exif, undefined)
    assert.equal(afterMeta.orientation, undefined)
  })

  it('downscales large images (2400x1600 -> 1600x1067) preserving aspect ratio', async () => {
    const largePng = await createSampleRgbSharp(2400, 1600).png().toBuffer()
    const result = await prepareBoardImage(largePng)
    assert.equal(result.width, 1600)
    assert.equal(result.height, 1067)
    assert.equal(result.mimeType, 'image/jpeg')
    assert.equal(result.originalMimeType, 'image/png')
    assert.equal(result.preprocessed, true)
  })

  it('rejects images smaller than MIN_IMAGE_DIMENSION with image_too_small', async () => {
    const tinyPng = await createSampleRgbSharp(32, 32).png().toBuffer()
    await assertRejectsImageError(prepareBoardImage(tinyPng), 'image_too_small')
  })

  it('rejects valid PNG magic header with corrupted body as invalid_image', async () => {
    const corruptPng = Buffer.concat([PNG_BYTES, Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01])])
    await assertRejectsImageError(prepareBoardImage(corruptPng), 'invalid_image')
  })
})
