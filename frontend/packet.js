export const LEVEL_PREFIX = Object.freeze({
  basic: 'T',
  standard: 'S',
  advanced: 'I',
  questions: 'Q'
});

export const PREFIX_LEVEL = Object.freeze({
  T: 'basic',
  S: 'standard',
  I: 'advanced',
  Q: 'questions'
});

const OFFLINE_VAULT_KEY = 'tek_tahta_offline_packets_v1';
const PACKET_MAGIC_0 = 0x54; // 'T'
const PACKET_MAGIC_1 = 0x54; // 'T'
const PACKET_VERSION = 0x01;
const FLAG_COMPRESSED = 0x01;
const FLAG_ENCRYPTED = 0x10;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const PBKDF2_ITERATIONS = 210000;
const PASSCODE_MIN_LEN = 4;
const PASSCODE_MAX_LEN = 32;
const MAX_DECOMPRESSED_BYTES = 512 * 1024;
const MAX_OFFLINE_PACKETS = 50;

const TOKEN_PATTERN = /^(TT1E?)-([TSIQ])-([A-Za-z0-9_-]+)\.([0-9a-f]{8})$/;

const FORBIDDEN_KEYS = new Set([
  'answer',
  'answers',
  'serverOnly',
  'SERVER_ONLY',
  'objective',
  'objectives',
  'support',
  'correct',
  'correctIndex',
  'correctAnswer',
  'passcode'
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

let memoryVault = [];
let useMemoryVault = false;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let i = 0; i < 256; i += 1) {
    let c = i;

    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }

    table[i] = c >>> 0;
  }

  return table;
})();

export class PacketError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'PacketError';
    this.code = code;
  }
}

function crc32Hex(bytes) {
  let crc = 0xffffffff;

  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }

  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  const base64 = btoa(binary);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input) {
  if (!input || /[^A-Za-z0-9_-]/.test(input)) {
    throw new PacketError('invalid_packet', 'Paket kodu geçersiz karakter içeriyor.');
  }

  const remainder = input.length % 4;

  if (remainder === 1) {
    throw new PacketError('invalid_packet', 'Paket kodu biçimi geçersiz.');
  }

  const padded = input
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    + (remainder === 0 ? '' : '='.repeat(4 - remainder));

  let binary;

  try {
    binary = atob(padded);
  } catch {
    throw new PacketError('invalid_packet', 'Paket kodu çözülemedi.');
  }

  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

function sanitizeText(value, fieldName, { allowEmpty = false } = {}) {
  const str = String(value ?? '').trim();

  if (!allowEmpty && !str) {
    throw new PacketError('invalid_packet', `Eksik paket alanı: ${fieldName}`);
  }

  return str;
}

function sanitizeLevelPayload(input) {
  if (!input || typeof input !== 'object') {
    throw new PacketError('invalid_packet', 'Geçersiz ders paketi verisi.');
  }

  const level = sanitizeText(input.level, 'level');

  if (!['basic', 'standard', 'advanced'].includes(level)) {
    throw new PacketError('invalid_level', 'Geçersiz öğrenme düzeyi.');
  }

  const lessonId = sanitizeText(input.lessonId, 'lessonId');
  const title = sanitizeText(input.title || lessonId, 'title');
  const material = sanitizeText(input.material, 'material');

  return {
    v: 1,
    lessonId,
    title,
    level,
    material
  };
}

// keepKey: öğretmenin işaretlediği doğru seçenek (key) ve açıklama (note) korunur.
// Yalnızca şifreli aktarımda taşınır; cihazda düz metin saklanan kayıtlara yazılmaz.
function sanitizeQuestionPayload(input, { keepKey = false } = {}) {
  if (!input || typeof input !== 'object') {
    throw new PacketError('invalid_packet', 'Geçersiz soru paketi verisi.');
  }

  const lessonId = sanitizeText(input.lessonId, 'lessonId');

  if (!Array.isArray(input.questions) || input.questions.length === 0) {
    throw new PacketError('invalid_packet', 'Soru listesi boş olamaz.');
  }

  const questions = input.questions.map((question, index) => {
    if (!question || typeof question !== 'object') {
      throw new PacketError('invalid_packet', `${index + 1}. soru geçersiz.`);
    }

    const id = sanitizeText(question.id ?? `q${index + 1}`, 'question.id');
    const text = sanitizeText(question.text, 'question.text');

    if (!Array.isArray(question.choices) || question.choices.length < 2) {
      throw new PacketError('invalid_packet', `${index + 1}. soru için en az iki seçenek gerekli.`);
    }

    const choices = question.choices.map(choice =>
      sanitizeText(choice, 'question.choice')
    );

    const clean = { id, text, choices };

    if (keepKey && Number.isInteger(question.key) && question.key >= 0 && question.key < choices.length) {
      clean.key = question.key;
      const note = String(question.note ?? '').trim().slice(0, 600);
      if (note) clean.note = note;
    }

    return clean;
  });

  return {
    v: 1,
    lessonId,
    questions
  };
}

function assertNoForbiddenKeys(value) {
  if (!value || typeof value !== 'object') {
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoForbiddenKeys(item);
    }

    return;
  }

  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new PacketError('invalid_packet', 'Pakette izin verilmeyen alan bulundu.');
    }

    assertNoForbiddenKeys(value[key]);
  }
}

async function compressDeflateRaw(bytes) {
  if (typeof globalThis.CompressionStream !== 'function') {
    return { bytes, compressed: false };
  }

  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new globalThis.CompressionStream('deflate-raw'));

  const buffer = await new Response(stream).arrayBuffer();
  const compressed = new Uint8Array(buffer);

  if (compressed.length >= bytes.length) {
    return { bytes, compressed: false };
  }

  return { bytes: compressed, compressed: true };
}

async function decompressDeflateRaw(bytes) {
  if (typeof globalThis.DecompressionStream !== 'function') {
    throw new PacketError(
      'unsupported_platform',
      'Bu cihaz sıkıştırılmış paketleri açmayı desteklemiyor.'
    );
  }

  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new globalThis.DecompressionStream('deflate-raw'));

  const reader = stream.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();

      if (done) break;

      total += value.byteLength;

      if (total > MAX_DECOMPRESSED_BYTES) {
        await reader.cancel();
        throw new PacketError('corrupted_packet', 'Paket boyutu güvenlik sınırını aşıyor.');
      }

      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof PacketError) {
      throw error;
    }

    throw new PacketError('corrupted_packet', 'Paket verisi açılamadı veya bozulmuş.');
  }

  const merged = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return merged;
}

function getSubtleCrypto() {
  const subtle = globalThis.crypto?.subtle;

  if (!subtle) {
    throw new PacketError(
      'unsupported_platform',
      'Bu cihaz şifreli paket desteğini sağlamıyor.'
    );
  }

  return subtle;
}

function normalizePasscode(passcode) {
  const value = String(passcode ?? '').trim();

  if (!value) {
    return '';
  }

  if (value.length < PASSCODE_MIN_LEN || value.length > PASSCODE_MAX_LEN) {
    throw new PacketError(
      'invalid_passcode',
      `Sınıf şifresi ${PASSCODE_MIN_LEN} ile ${PASSCODE_MAX_LEN} karakter arasında olmalıdır.`
    );
  }

  return value;
}

async function deriveAesKey(passcode, salt) {
  const subtle = getSubtleCrypto();
  const keyMaterial = await subtle.importKey(
    'raw',
    textEncoder.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptBody(body, headerAndFlags, passcode) {
  const subtle = getSubtleCrypto();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesKey(passcode, salt);

  const encryptedBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: headerAndFlags },
    key,
    body
  );

  const cipherBytes = new Uint8Array(encryptedBuffer);
  const packed = new Uint8Array(SALT_BYTES + IV_BYTES + cipherBytes.length);

  packed.set(salt, 0);
  packed.set(iv, SALT_BYTES);
  packed.set(cipherBytes, SALT_BYTES + IV_BYTES);

  return packed;
}

async function decryptBody(packed, headerAndFlags, passcode) {
  if (packed.length < SALT_BYTES + IV_BYTES + 16) {
    throw new PacketError('corrupted_packet', 'Şifreli paket eksik veya bozulmuş.');
  }

  const subtle = getSubtleCrypto();
  const salt = packed.subarray(0, SALT_BYTES);
  const iv = packed.subarray(SALT_BYTES, SALT_BYTES + IV_BYTES);
  const cipherBytes = packed.subarray(SALT_BYTES + IV_BYTES);
  const key = await deriveAesKey(passcode, salt);

  try {
    const plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: headerAndFlags },
      key,
      cipherBytes
    );

    return new Uint8Array(plainBuffer);
  } catch {
    throw new PacketError('wrong_passcode', 'Sınıf şifresi hatalı veya paket bozulmuş.');
  }
}

function parseTokenParts(token) {
  const cleaned = String(token ?? '').trim().replace(/\s+/g, '');

  if (!cleaned) {
    throw new PacketError('invalid_packet', 'Paket kodu boş.');
  }

  const match = TOKEN_PATTERN.exec(cleaned);

  if (!match) {
    throw new PacketError(
      'invalid_packet',
      'Geçerli bir TT1 paket kodu girin.'
    );
  }

  const [, format, prefix, encoded, checksum] = match;
  const level = PREFIX_LEVEL[prefix];

  if (!level) {
    throw new PacketError('invalid_packet', 'Paket düzeyi tanınmadı.');
  }

  const bytes = base64UrlToBytes(encoded);
  const actualChecksum = crc32Hex(bytes);

  if (actualChecksum !== checksum) {
    throw new PacketError(
      'corrupted_packet',
      'Paket kodu bozulmuş veya eksik kopyalanmış.'
    );
  }

  if (
    bytes.length < 5 ||
    bytes[0] !== PACKET_MAGIC_0 ||
    bytes[1] !== PACKET_MAGIC_1 ||
    bytes[2] !== PACKET_VERSION ||
    bytes[3] !== prefix.charCodeAt(0)
  ) {
    throw new PacketError('corrupted_packet', 'Paket başlığı geçersiz.');
  }

  const encrypted = format === 'TT1E';
  const flags = bytes[4];
  const headerEncrypted = Boolean(flags & FLAG_ENCRYPTED);

  if (encrypted !== headerEncrypted) {
    throw new PacketError('corrupted_packet', 'Paket bayrağı ile biçimi uyuşmuyor.');
  }

  return {
    format,
    encrypted,
    prefix,
    level,
    checksum,
    length: cleaned.length,
    bytes
  };
}

async function encodePacket(prefix, payload, options = {}) {
  const passcode = normalizePasscode(options?.passcode);
  const rawBytes = textEncoder.encode(JSON.stringify(payload));
  const { bytes: prepared, compressed } = await compressDeflateRaw(rawBytes);

  const flags =
    (compressed ? FLAG_COMPRESSED : 0) |
    (passcode ? FLAG_ENCRYPTED : 0);

  const headerAndFlags = new Uint8Array([
    PACKET_MAGIC_0,
    PACKET_MAGIC_1,
    PACKET_VERSION,
    prefix.charCodeAt(0),
    flags
  ]);

  const body = passcode
    ? await encryptBody(prepared, headerAndFlags, passcode)
    : prepared;

  const frame = new Uint8Array(headerAndFlags.length + body.length);
  frame.set(headerAndFlags, 0);
  frame.set(body, headerAndFlags.length);

  const format = passcode ? 'TT1E' : 'TT1';
  const encoded = bytesToBase64Url(frame);
  const checksum = crc32Hex(frame);

  return `${format}-${prefix}-${encoded}.${checksum}`;
}

export function inspectPacket(token) {
  const { format, encrypted, prefix, level, checksum, length } = parseTokenParts(token);

  return {
    format,
    encrypted,
    prefix,
    level,
    checksum,
    length
  };
}

export async function encodeLevelPacket(input, options = {}) {
  const payload = sanitizeLevelPayload(input);
  const prefix = LEVEL_PREFIX[payload.level];
  return encodePacket(prefix, payload, options);
}

export async function encodeQuestionPacket(input, options = {}) {
  const payload = sanitizeQuestionPayload(input, { keepKey: Boolean(options?.passcode) });
  return encodePacket(LEVEL_PREFIX.questions, payload, options);
}

export async function decodePacket(token, options = {}) {
  const parts = parseTokenParts(token);
  const headerAndFlags = parts.bytes.subarray(0, 5);
  const flags = parts.bytes[4];
  let body = parts.bytes.subarray(5);

  if (parts.encrypted) {
    const passcode = String(options?.passcode ?? '').trim();

    if (!passcode) {
      throw new PacketError(
        'passcode_required',
        'Bu paket şifrelidir. Lütfen sınıf şifresini girin.'
      );
    }

    body = await decryptBody(body, headerAndFlags, passcode);
  }

  if (flags & FLAG_COMPRESSED) {
    body = await decompressDeflateRaw(body);
  }

  let jsonText;

  try {
    jsonText = textDecoder.decode(body);
  } catch {
    throw new PacketError('corrupted_packet', 'Paket metni geçerli UTF-8 değil.');
  }

  let parsed;

  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new PacketError('corrupted_packet', 'Paket içeriği okunamadı.');
  }

  if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) {
    throw new PacketError('invalid_packet', 'Desteklenmeyen paket sürümü.');
  }

  assertNoForbiddenKeys(parsed);

  if (parts.prefix === LEVEL_PREFIX.questions) {
    const clean = sanitizeQuestionPayload(parsed, { keepKey: parts.encrypted });

    return {
      format: parts.format,
      encrypted: parts.encrypted,
      prefix: parts.prefix,
      level: 'questions',
      ...clean
    };
  }

  const clean = sanitizeLevelPayload(parsed);

  if (LEVEL_PREFIX[clean.level] !== parts.prefix) {
    throw new PacketError(
      'corrupted_packet',
      'Paket ön eki ile içerik düzeyi uyuşmuyor.'
    );
  }

  return {
    format: parts.format,
    encrypted: parts.encrypted,
    prefix: parts.prefix,
    ...clean
  };
}

export function selectPacketForLevel(tokens, targetLevel) {
  const desiredPrefix = LEVEL_PREFIX[targetLevel] ?? (
    Object.hasOwn(PREFIX_LEVEL, targetLevel) ? targetLevel : null
  );

  if (!desiredPrefix) {
    throw new PacketError('invalid_level', 'Geçersiz düzey seçimi.');
  }

  if (!Array.isArray(tokens)) {
    throw new PacketError('level_not_found', 'Uygun düzey paketi bulunamadı.');
  }

  for (const token of tokens) {
    try {
      const info = inspectPacket(token);

      if (info.prefix === desiredPrefix) {
        return String(token).trim().replace(/\s+/g, '');
      }
    } catch {
      // Bozuk veya uyumsuz paket atlanır.
    }
  }

  throw new PacketError(
    'level_not_found',
    'Seçilen düzeye uygun geçerli bir paket bulunamadı.'
  );
}

function validateVaultRecord(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return null;
  }

  try {
    assertNoForbiddenKeys(item);
  } catch {
    return null;
  }

  if (
    typeof item.id !== 'string' || !item.id.trim() ||
    typeof item.lessonId !== 'string' || !item.lessonId.trim() ||
    typeof item.title !== 'string' || !item.title.trim() ||
    typeof item.level !== 'string' || !Object.hasOwn(LEVEL_PREFIX, item.level) ||
    typeof item.prefix !== 'string' || !Object.hasOwn(PREFIX_LEVEL, item.prefix) ||
    LEVEL_PREFIX[item.level] !== item.prefix
  ) {
    return null;
  }

  const savedAt = typeof item.savedAt === 'string' ? item.savedAt : '';

  if (item.encrypted === true) {
    if (typeof item.token !== 'string' || !item.token.trim()) {
      return null;
    }

    try {
      const info = inspectPacket(item.token);
      if (!info.encrypted || info.prefix !== item.prefix) {
        return null;
      }
    } catch {
      return null;
    }

    return {
      id: item.id,
      prefix: item.prefix,
      level: item.level,
      lessonId: item.lessonId,
      title: item.title,
      encrypted: true,
      token: item.token.trim().replace(/\s+/g, ''),
      savedAt
    };
  }

  if (item.level === 'questions') {
    try {
      const clean = sanitizeQuestionPayload({
        lessonId: item.lessonId,
        questions: item.questions
      });

      return {
        id: item.id,
        prefix: item.prefix,
        level: 'questions',
        lessonId: clean.lessonId,
        title: item.title,
        questions: clean.questions,
        encrypted: false,
        savedAt
      };
    } catch {
      return null;
    }
  }

  if (typeof item.material !== 'string' || !item.material.trim()) {
    return null;
  }

  return {
    id: item.id,
    prefix: item.prefix,
    level: item.level,
    lessonId: item.lessonId,
    title: item.title,
    material: item.material,
    encrypted: false,
    savedAt
  };
}

function readVaultRaw() {
  if (useMemoryVault) {
    return [...memoryVault];
  }

  try {
    const raw = localStorage.getItem(OFFLINE_VAULT_KEY);

    if (!raw) {
      memoryVault = [];
      return [];
    }

    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      return [];
    }

    const valid = [];

    for (const item of parsed) {
      const clean = validateVaultRecord(item);
      if (clean) {
        valid.push(clean);
      }
    }

    memoryVault = valid;
    return [...memoryVault];
  } catch {
    useMemoryVault = true;
    return [...memoryVault];
  }
}

function writeVaultRaw(items) {
  const trimmed = items.slice(0, MAX_OFFLINE_PACKETS);
  memoryVault = [...trimmed];

  if (useMemoryVault) {
    return;
  }

  try {
    localStorage.setItem(OFFLINE_VAULT_KEY, JSON.stringify(trimmed));
  } catch {
    useMemoryVault = true;
  }
}

export function saveOfflinePacket(packet, options = {}) {
  if (!packet || typeof packet !== 'object') {
    throw new PacketError('invalid_packet', 'Kaydedilecek paket geçersiz.');
  }

  const isQuestions = packet.level === 'questions' || packet.prefix === 'Q';
  const cleanPayload = isQuestions
    ? sanitizeQuestionPayload(packet)
    : sanitizeLevelPayload(packet);

  const prefix = isQuestions ? 'Q' : LEVEL_PREFIX[cleanPayload.level];
  const level = isQuestions ? 'questions' : cleanPayload.level;
  const title = isQuestions
    ? sanitizeText(packet.title || cleanPayload.lessonId, 'title')
    : cleanPayload.title;
  const id = `${cleanPayload.lessonId}:${prefix}`;
  const existing = readVaultRaw();

  let record;

  if (packet.encrypted) {
    const rawToken = String(options?.token ?? packet.token ?? '').trim().replace(/\s+/g, '');

    if (!rawToken) {
      throw new PacketError('invalid_packet', 'Şifreli paketi kaydetmek için geçerli paket kodu gereklidir.');
    }

    const info = inspectPacket(rawToken);

    if (!info.encrypted || info.prefix !== prefix) {
      throw new PacketError('invalid_packet', 'Şifreli paket kodu ile içerik bilgileri uyuşmuyor.');
    }

    // Şifreli TT1E paketlerinde açık ders metni, sorular veya şifre localStorage'a yazılmaz.
    record = {
      id,
      prefix,
      level,
      lessonId: cleanPayload.lessonId,
      title,
      encrypted: true,
      token: rawToken,
      savedAt: new Date().toISOString()
    };
  } else {
    record = isQuestions
      ? {
        id,
        prefix,
        level: 'questions',
        lessonId: cleanPayload.lessonId,
        title,
        questions: cleanPayload.questions,
        encrypted: false,
        savedAt: new Date().toISOString()
      }
      : {
        id,
        prefix,
        level: cleanPayload.level,
        lessonId: cleanPayload.lessonId,
        title,
        material: cleanPayload.material,
        encrypted: false,
        savedAt: new Date().toISOString()
      };
  }

  const next = [record, ...existing.filter(item => item.id !== id)];
  writeVaultRaw(next);
  return record;
}

export function listOfflinePackets() {
  return readVaultRaw();
}

export function removeOfflinePacket(id) {
  const target = String(id ?? '');
  const next = readVaultRaw().filter(item => item.id !== target);
  writeVaultRaw(next);
  return next;
}
