export const API_MODE = 'api';

const STUDENT_PROFILE_KEY = 'tek_tahta_student_v1';
const SERVER_URL_KEY = 'tek_tahta_server_url_v1';
const NATIVE_SESSION_KEY = 'tek_tahta_native_session_v1';
const SERVER_PROBE_TIMEOUT_MS = 2500;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp'
]);

let teacherSessionPromise = null;
let nativeSessionCookie = '';
let memoryStudentProfile = null;
let memoryServerUrl = '';
let useMemoryStorage = false;

function getNativeSessionCookie() {
  try {
    const stored = globalThis.sessionStorage?.getItem(NATIVE_SESSION_KEY);
    if (typeof stored === 'string' && stored.startsWith('tahta_session=')) {
      nativeSessionCookie = stored;
      return stored;
    }
    if (stored === null) {
      return nativeSessionCookie;
    }
  } catch {
    // sessionStorage kullanılamıyorsa bellek içi kopyaya düşülür.
  }

  return nativeSessionCookie;
}

function setNativeSessionCookie(value) {
  nativeSessionCookie = value ? String(value) : '';

  try {
    if (nativeSessionCookie) {
      globalThis.sessionStorage?.setItem(NATIVE_SESSION_KEY, nativeSessionCookie);
    } else {
      globalThis.sessionStorage?.removeItem(NATIVE_SESSION_KEY);
    }
  } catch {
    // sessionStorage kullanılamıyorsa yalnızca bellekte tutulur.
  }
}

export function isNativeMobile() {
  return Boolean(globalThis.Capacitor?.isNativePlatform?.());
}

function getNativeHttpPlugin() {
  if (!isNativeMobile()) {
    return null;
  }

  const plugin = globalThis.Capacitor?.Plugins?.CapacitorHttp;
  return plugin && typeof plugin.request === 'function' ? plugin : null;
}

function extractSessionCookie(headers) {
  if (!headers || typeof headers !== 'object') {
    return;
  }

  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== 'set-cookie') {
      continue;
    }

    const entries = Array.isArray(value) ? value : [value];

    for (const entry of entries) {
      if (typeof entry !== 'string') {
        continue;
      }

      const match = /(?:^|,\s*)tahta_session=([^;\s]*)/i.exec(entry);

      if (!match) {
        continue;
      }

      setNativeSessionCookie(match[1] ? `tahta_session=${match[1]}` : '');
    }
  }
}

async function fileToBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary);
}

function parseNativePayload(raw) {
  if (raw === null || raw === undefined) {
    return { parsed: null, ok: false };
  }

  if (typeof raw === 'object') {
    return { parsed: raw, ok: true };
  }

  if (typeof raw === 'string') {
    try {
      return { parsed: JSON.parse(raw), ok: true };
    } catch {
      return { parsed: null, ok: false };
    }
  }

  return { parsed: null, ok: false };
}

async function nativeRequest(nativeHttp, url, options = {}, teacherRequest = false) {
  const method = String(options.method || 'GET').toUpperCase();
  const headers = { ...(options.headers || {}) };

  const activeCookie = getNativeSessionCookie();
  if (activeCookie && !Object.keys(headers).some(k => k.toLowerCase() === 'cookie')) {
    headers.Cookie = activeCookie;
  }

  let data;

  if (options.body !== undefined && options.body !== null) {
    if (typeof options.body === 'string') {
      try {
        data = JSON.parse(options.body);
      } catch {
        data = options.body;
      }
    } else {
      data = options.body;
    }
  }

  let response;

  try {
    response = await nativeHttp.request({
      url,
      method,
      headers,
      ...(data !== undefined ? { data } : {}),
      connectTimeout: 10000,
      readTimeout: 65000,
      responseType: 'json'
    });
  } catch {
    throw new ApiError(
      'network_error',
      'Sunucuya ulaşılamadı. Bağlantıyı kontrol edin.'
    );
  }

  extractSessionCookie(response?.headers);

  const status = Number(response?.status) || 0;
  const httpOk = status >= 200 && status < 300;

  if (teacherRequest && status === 401) {
    teacherSessionPromise = null;
    setNativeSessionCookie('');
  }

  const { parsed, ok } = parseNativePayload(response?.data);

  if (!httpOk) {
    throw new ApiError(
      parsed?.code || 'internal_error',
      parsed?.error || 'İşlem tamamlanamadı.'
    );
  }

  if (!ok) {
    throw new ApiError('internal_error', 'İşlem tamamlanamadı.');
  }

  return parsed;
}

function normalizeServerUrl(value) {
  const raw = String(value ?? '').trim();

  if (!raw) {
    return '';
  }

  let parsed;

  try {
    parsed = new URL(raw);
  } catch {
    throw new ApiError(
      'invalid_server_url',
      'Geçerli bir sunucu adresi girin (ör. http://192.168.43.1:3000).'
    );
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new ApiError(
      'invalid_server_url',
      'Sunucu adresi http:// veya https:// ile başlamalıdır.'
    );
  }

  const pathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${pathname}`;
}

function getDefaultMetaApiBaseUrl() {
  try {
    const meta = globalThis.document?.querySelector?.('meta[name="tek-tahta-api-base"]');
    const content = String(meta?.getAttribute?.('content') ?? '').trim();
    return content ? normalizeServerUrl(content) : '';
  } catch {
    return '';
  }
}

export function getApiBaseUrl() {
  const defaultMeta = isNativeMobile() ? getDefaultMetaApiBaseUrl() : '';

  if (isNativeMobile() && defaultMeta) {
    return defaultMeta;
  }

  if (useMemoryStorage) {
    return memoryServerUrl || defaultMeta;
  }

  try {
    const raw = localStorage.getItem(SERVER_URL_KEY);

    if (!raw) {
      memoryServerUrl = '';
      return defaultMeta;
    }

    memoryServerUrl = normalizeServerUrl(raw);
    return memoryServerUrl || defaultMeta;
  } catch {
    useMemoryStorage = true;
    return memoryServerUrl || defaultMeta;
  }
}

export function setApiBaseUrl(url) {
  const normalized = normalizeServerUrl(url);
  memoryServerUrl = normalized;
  teacherSessionPromise = null;
  setNativeSessionCookie('');

  if (useMemoryStorage) {
    return normalized;
  }

  try {
    if (normalized) {
      localStorage.setItem(SERVER_URL_KEY, normalized);
    } else {
      localStorage.removeItem(SERVER_URL_KEY);
    }
  } catch {
    useMemoryStorage = true;
  }

  return normalized;
}

export function clearApiBaseUrl() {
  memoryServerUrl = '';
  teacherSessionPromise = null;
  setNativeSessionCookie('');

  try {
    localStorage.removeItem(SERVER_URL_KEY);
    useMemoryStorage = false;
  } catch {
    useMemoryStorage = true;
  }
}

export function isOfflineShareSupported() {
  const plugin = isNativeMobile() ? globalThis.Capacitor?.Plugins?.TekTahtaShare : null;
  return Boolean(plugin && typeof plugin.startBroadcast === 'function');
}

function getOfflineSharePlugin() {
  const plugin = isNativeMobile() ? globalThis.Capacitor?.Plugins?.TekTahtaShare : null;
  return plugin && typeof plugin.startBroadcast === 'function' ? plugin : null;
}

export async function startOfflineBroadcast({ title = '', packets = [] } = {}) {
  const plugin = getOfflineSharePlugin();

  if (!plugin) {
    throw new ApiError(
      'offline_share_unsupported',
      'Doğrudan sınıf yayını yalnızca mobil uygulamada desteklenir.'
    );
  }

  return plugin.startBroadcast({ title: String(title ?? '').trim(), packets });
}

export async function stopOfflineBroadcast() {
  const plugin = getOfflineSharePlugin();

  if (!plugin || typeof plugin.stopBroadcast !== 'function') {
    return { running: false };
  }

  return plugin.stopBroadcast();
}

async function fetchOfflinePacketsFromCandidate(candidateUrl) {
  const target = `${candidateUrl}/packets`;
  const nativeHttp = getNativeHttpPlugin();

  if (nativeHttp) {
    try {
      const response = await nativeHttp.request({
        url: target,
        method: 'GET',
        connectTimeout: SERVER_PROBE_TIMEOUT_MS,
        readTimeout: SERVER_PROBE_TIMEOUT_MS,
        responseType: 'json'
      });

      if ((Number(response?.status) || 0) < 200 || (Number(response?.status) || 0) >= 300) {
        return null;
      }

      const { parsed, ok } = parseNativePayload(response?.data);
      if (!ok || parsed?.ok !== true || !Array.isArray(parsed.packets) || parsed.packets.length === 0) {
        return null;
      }

      return {
        sourceUrl: candidateUrl,
        title: String(parsed.title ?? '').trim(),
        packets: parsed.packets
      };
    } catch {
      return null;
    }
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), SERVER_PROBE_TIMEOUT_MS);

  try {
    const response = await fetch(target, { method: 'GET', signal: controller.signal });
    if (!response.ok) {
      return null;
    }

    const parsed = await response.json();
    if (parsed?.ok !== true || !Array.isArray(parsed.packets) || parsed.packets.length === 0) {
      return null;
    }

    return {
      sourceUrl: candidateUrl,
      title: String(parsed.title ?? '').trim(),
      packets: parsed.packets
    };
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function discoverOfflinePackets() {
  const candidates = [];
  const plugin = getOfflineSharePlugin();

  if (plugin && typeof plugin.getGatewayIp === 'function') {
    try {
      const info = await plugin.getGatewayIp();
      const gw = String(info?.gatewayIp ?? '').trim();
      const port = Number(info?.port) || 3847;
      if (gw && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(gw)) {
        candidates.push(`http://${gw}:${port}`);
      }
    } catch {
      // Varsayılan hotspot adresleriyle devam edilir.
    }
  }

  for (const fallback of [
    'http://192.168.43.1:3847',
    'http://172.20.10.1:3847',
    'http://192.168.137.1:3847',
    'http://10.0.2.2:3847'
  ]) {
    if (!candidates.includes(fallback)) {
      candidates.push(fallback);
    }
  }

  const results = await Promise.all(
    candidates.map(url => fetchOfflinePacketsFromCandidate(url))
  );

  const found = results.find(Boolean);

  if (!found) {
    throw new ApiError(
      'offline_broadcast_not_found',
      'Sınıfta açık bir ders yayını bulunamadı. Öğretmeninin açtığı Wi-Fi ağına bağlı olduğundan emin ol veya ders kodunu elle gir.'
    );
  }

  return found;
}

export async function probeServerUrl(url) {
  let normalized;

  try {
    normalized = normalizeServerUrl(url);
  } catch {
    return false;
  }

  if (!normalized) {
    return false;
  }

  const nativeHttp = getNativeHttpPlugin();

  if (nativeHttp) {
    try {
      const response = await nativeHttp.request({
        url: `${normalized}/api/health`,
        method: 'GET',
        connectTimeout: SERVER_PROBE_TIMEOUT_MS,
        readTimeout: SERVER_PROBE_TIMEOUT_MS,
        responseType: 'json'
      });

      if ((Number(response?.status) || 0) < 200 || (Number(response?.status) || 0) >= 300) {
        return false;
      }

      const { parsed, ok } = parseNativePayload(response?.data);
      return Boolean(ok && parsed?.ok === true);
    } catch {
      return false;
    }
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), SERVER_PROBE_TIMEOUT_MS);

  try {
    const response = await fetch(`${normalized}/api/health`, {
      method: 'GET',
      signal: controller.signal
    });

    if (!response.ok) {
      return false;
    }

    const data = await response.json();
    return Boolean(data?.ok === true);
  } catch {
    return false;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export class ApiError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

async function request(path, options = {}, teacherRequest = false) {
  const baseUrl = getApiBaseUrl();

  if (isNativeMobile() && !baseUrl) {
    throw new ApiError(
      'server_not_configured',
      'Sunucu adresi ayarlı değil. Yerel sınıf sunucusunun adresini girin.'
    );
  }

  const url = baseUrl ? `${baseUrl}/api/${path}` : `/api/${path}`;
  const nativeHttp = getNativeHttpPlugin();

  if (nativeHttp) {
    return nativeRequest(nativeHttp, url, options, teacherRequest);
  }

  let response;

  try {
    response = await fetch(url, {
      ...options,
      credentials: baseUrl ? 'include' : 'same-origin'
    });
  } catch {
    throw new ApiError(
      'network_error',
      'Sunucuya ulaşılamadı. Bağlantıyı kontrol edin.'
    );
  }

  if (teacherRequest && response.status === 401) {
    teacherSessionPromise = null;
  }

  let data;

  try {
    data = await response.json();
  } catch (error) {
    if (!response.ok) {
      throw new ApiError('internal_error', 'İşlem tamamlanamadı.');
    }

    if (error instanceof SyntaxError) {
      throw new ApiError('internal_error', 'İşlem tamamlanamadı.');
    }

    throw new ApiError(
      'network_error',
      'Sunucuya ulaşılamadı. Bağlantıyı kontrol edin.'
    );
  }

  if (!response.ok) {
    throw new ApiError(
      data?.code || 'internal_error',
      data?.error || 'İşlem tamamlanamadı.'
    );
  }

  return data;
}

function jsonRequest(method, body) {
  return {
    method,
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  };
}

async function teacherRequest(path, options = {}) {
  await ensureTeacherSession();
  return request(path, options, true);
}

function lessonTitle(text) {
  const firstLine = String(text ?? '')
    .trim()
    .split(/\r?\n/, 1)[0]
    .trim();

  return firstLine.length > 80
    ? `${firstLine.slice(0, 77)}...`
    : firstLine;
}

function normalizeLesson(data) {
  return {
    subject: 'Matematik',
    title: lessonTitle(data.text),
    ...data
  };
}

function lessonPath(lessonId) {
  return `lessons/${encodeURIComponent(lessonId)}`;
}

function saveStoredStudentProfile({ studentNo, name }) {
  const profile = {
    studentNo: String(studentNo ?? '').trim(),
    name: String(name ?? '').trim()
  };

  memoryStudentProfile = profile;

  if (useMemoryStorage) {
    return;
  }

  try {
    localStorage.setItem(STUDENT_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    useMemoryStorage = true;
  }
}

export function getStoredStudentProfile() {
  if (useMemoryStorage) {
    return memoryStudentProfile ? { ...memoryStudentProfile } : null;
  }

  let raw;

  try {
    raw = localStorage.getItem(STUDENT_PROFILE_KEY);
  } catch {
    useMemoryStorage = true;
    return memoryStudentProfile ? { ...memoryStudentProfile } : null;
  }

  if (!raw) {
    memoryStudentProfile = null;
    return null;
  }

  try {
    const profile = JSON.parse(raw);

    if (
      !profile ||
      typeof profile.studentNo !== 'string' ||
      typeof profile.name !== 'string' ||
      !profile.studentNo.trim() ||
      !profile.name.trim()
    ) {
      clearStoredStudentProfile();
      return null;
    }

    memoryStudentProfile = {
      studentNo: profile.studentNo.trim(),
      name: profile.name.trim()
    };

    return { ...memoryStudentProfile };
  } catch {
    clearStoredStudentProfile();
    return null;
  }
}

export function clearStoredStudentProfile() {
  memoryStudentProfile = null;

  try {
    localStorage.removeItem(STUDENT_PROFILE_KEY);
    useMemoryStorage = false;
  } catch {
    useMemoryStorage = true;
  }
}

export function resetStudentDemoSession() {
  clearStoredStudentProfile();
}

// Çevrimdışı çözülen soru paketinin sonucu. Öğrenci cihazı bağlantı gelince çağırır.
export function sendOfflineResult(result) {
  return request('offline-results', {
    ...jsonRequest('POST', result),
    signal: AbortSignal.timeout(10000)
  });
}

export async function listIncomingResults() {
  const data = await teacherRequest('offline-results', { method: 'GET' });
  return Array.isArray(data?.results) ? data.results : [];
}

export async function checkHealth() {
  return request('health', { method: 'GET' });
}

export async function ensureTeacherSession() {
  if (!teacherSessionPromise) {
    teacherSessionPromise = request('session', {
      method: 'POST'
    }).catch(error => {
      teacherSessionPromise = null;
      throw error;
    });
  }

  return teacherSessionPromise;
}

export async function extractBoardTextFromImage(file) {
  if (!file) {
    throw new ApiError('empty_image', 'Bir görsel seçin.');
  }

  if (
    typeof file.type !== 'string' ||
    !ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())
  ) {
    throw new ApiError(
      'unsupported_image_format',
      'Görsel biçimi desteklenmiyor. PNG, JPEG veya WebP seçin.'
    );
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new ApiError('empty_image', 'Görsel boş.');
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new ApiError(
      'image_too_large',
      'Görsel boyutu 5 MB sınırını aşıyor.'
    );
  }

  const nativeHttp = getNativeHttpPlugin();

  let data;

  if (nativeHttp) {
    const base64 = await fileToBase64(file);
    data = await teacherRequest(
      'board/read',
      jsonRequest('POST', {
        image: base64,
        mimeType: file.type || 'image/jpeg'
      })
    );
  } else {
    data = await teacherRequest('board/read', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream'
      },
      body: file
    });
  }

  return {
    text: data.text ?? '',
    needsReview: Boolean(data.needsReview),
    source: 'image',
    fileName: file.name || 'tahta-gorseli',
    sizeBytes: data.byteLength ?? file.size
  };
}

export async function seedSampleLesson() {
  const data = await teacherRequest('lessons/sample', {
    method: 'POST'
  });

  return normalizeLesson(data);
}

export async function listLessons() {
  const data = await teacherRequest('lessons', {
    method: 'GET'
  });

  return {
    lessons: data.lessons.map(lesson => ({
      subject: 'Matematik',
      ...lesson
    }))
  };
}

export async function getLesson(lessonId) {
  const data = await teacherRequest(lessonPath(lessonId), {
    method: 'GET'
  });

  return normalizeLesson(data);
}

export async function getPublicLesson(lessonId) {
  if (!String(lessonId ?? '').trim()) {
    throw new ApiError('not_found', 'Ders bulunamadı.');
  }

  const { id, title, status } = await request(
    `${lessonPath(lessonId)}/public`,
    { method: 'GET' }
  );

  return { id, title, status };
}

export async function getActiveLesson(lessonId) {
  if (String(lessonId ?? '').trim()) {
    return await getLesson(lessonId);
  }

  const { lessons } = await listLessons();

  if (lessons.length === 0) {
    return null;
  }

  return await getLesson(lessons[0].id);
}

export async function generateLevelsFromText(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new ApiError('invalid_lesson', 'Önce tahta metnini girin.');
  }

  const data = await teacherRequest(
    'lessons',
    jsonRequest('POST', { text })
  );

  return normalizeLesson(data);
}

export async function createLesson({ text, levels }) {
  const data = await teacherRequest(
    'lessons',
    jsonRequest('POST', { text, levels })
  );

  return normalizeLesson(data);
}

export async function updateLessonLevels({ lessonId, text, levels }) {
  const data = await teacherRequest(
    lessonPath(lessonId),
    jsonRequest('PATCH', { text, levels })
  );

  return normalizeLesson(data);
}

export async function publishLesson({ lessonId }) {
  return teacherRequest(`${lessonPath(lessonId)}/publish`, {
    method: 'POST'
  });
}

export async function openAttempt({ lessonId, studentNo, name, level }) {
  const data = await request(
    `${lessonPath(lessonId)}/attempts`,
    jsonRequest('POST', { studentNo, name, level })
  );

  saveStoredStudentProfile({ studentNo, name });

  return data;
}

export async function submitAttempt({ attemptId, studentNo, answers }) {
  return request(
    `attempts/${encodeURIComponent(attemptId)}/submit`,
    jsonRequest('POST', { studentNo, answers })
  );
}

export async function getSummary({ lessonId }) {
  return teacherRequest(`${lessonPath(lessonId)}/summary`, {
    method: 'GET'
  });
}

export async function getStudentDetails({ lessonId }) {
  return teacherRequest(`${lessonPath(lessonId)}/students`, {
    method: 'GET'
  });
}

export async function getStudentDetail({ lessonId, studentNo }) {
  return teacherRequest(
    `${lessonPath(lessonId)}/students/${encodeURIComponent(studentNo)}`,
    { method: 'GET' }
  );
}

export async function getOrCreateSessionId(role) {
  if (role === 'teacher') {
    await ensureTeacherSession();
    return 'teacher-session';
  }

  if (role === 'student') {
    return getStoredStudentProfile()?.studentNo ?? null;
  }

  return null;
}
