export const API_MODE = 'api';

const STUDENT_PROFILE_KEY = 'tek_tahta_student_v1';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp'
]);

let teacherSessionPromise = null;
let memoryStudentProfile = null;
let useMemoryStorage = false;

export class ApiError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

async function request(path, options = {}, teacherRequest = false) {
  let response;

  try {
    response = await fetch(`/api/${path}`, {
      ...options,
      credentials: 'same-origin'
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
      'Görsel boyutu 10 MB sınırını aşıyor.'
    );
  }

  const data = await teacherRequest('board/read', {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream'
    },
    body: file
  });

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
