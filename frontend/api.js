export const API_MODE = 'mock';

export class ApiError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

const STORAGE_KEY = 'tek_tahta_mock_v2';
const DEFAULT_LESSON_ID = 'demo-kesirler';
const SECOND_LESSON_ID = 'demo-esit-payda';
const DEFAULT_SUBJECT = 'Matematik';
const LEVELS = Object.freeze(['basic', 'standard', 'advanced']);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const EXTRACT_DELAY_MS = 450;
const GENERATE_DELAY_MS = 500;
const SEED_TIME = '2026-01-01T09:00:00.000Z';

const DEMO_LESSON = {
  id: DEFAULT_LESSON_ID,
  subject: DEFAULT_SUBJECT,
  text: 'Farklı paydalı kesirleri toplama: 1/2 + 1/4',
  source: 'sample',
  levels: {
    basic: 'Bir bütünü dört eş parçaya böl. Yarısı iki parçadır. Bir çeyrek daha boyarsan dört parçanın üçü boyanır. 1/2 + 1/4 = 3/4.',
    standard: 'Ortak payda 4 olur. 1/2 kesrini 2/4 olarak yaz. 2/4 + 1/4 = 3/4.',
    advanced: 'Bir deponun yarısı dolu. Kapasitesinin dörtte biri kadar daha su eklendiğinde ne kadarı boş kalır? 1/2 + 1/4 = 3/4 doludur. Geriye 1/4 boş alan kalır.'
  }
};

const SECOND_LESSON = {
  id: SECOND_LESSON_ID,
  subject: DEFAULT_SUBJECT,
  text: 'Paydası eşit kesirleri toplama: 2/7 + 3/7',
  source: 'sample',
  levels: {
    basic: 'Bir bütünü yedi eş parçaya böl. Önce 2 parçayı boya, sonra 3 parça daha boya. Toplam 5 parça boyanmış olur. 2/7 + 3/7 = 5/7.',
    standard: 'Paydalar eşit olduğu için payda aynı kalır. Yalnızca payları topla: 2 + 3 = 5. Sonuç 5/7 olur. 2/7 + 3/7 = 5/7.',
    advanced: "Bir kitabın 2/7'si sabah, 3/7'si akşam okundu. Toplam ne kadarı okunmuştur ve ne kadarı kalmıştır? 2/7 + 3/7 = 5/7 okunmuştur. Geriye 2/7 kalır."
  }
};

const QUESTIONS = [
  {
    id: 'q1',
    text: '1/3 ve 1/6 için en küçük ortak payda kaçtır?',
    choices: ['3', '6', '9']
  },
  {
    id: 'q2',
    text: '2/5 kesrinin paydası 10 olan eşdeğeri hangisidir?',
    choices: ['2/10', '3/10', '4/10']
  },
  {
    id: 'q3',
    text: '2/7 + 3/7 kaçtır?',
    choices: ['5/7', '5/14', '6/7']
  }
];

const OBJECTIVES = [
  { id: 'common', label: 'Ortak payda seçme' },
  { id: 'equivalent', label: 'Eşdeğer kesir oluşturma' },
  { id: 'sum', label: 'Payları toplama' }
];

// Geçici mock değerlendirme — API bağlandığında sunucuya taşınacak
const SERVER_ONLY = {
  q1: {
    answer: 1,
    objective: 'common',
    support: "İki paydanın da katı olan ilk sayıyı bul. Örneğin 2 ve 5 için bu sayı 10'dur."
  },
  q2: {
    answer: 2,
    objective: 'equivalent',
    support: 'Payı ve paydayı aynı sayıyla çarp. Örneğin 1/3 = (1 × 2)/(3 × 2) = 2/6.'
  },
  q3: {
    answer: 0,
    objective: 'sum',
    support: 'Parçalar aynı büyüklükteyse yalnızca payları topla. Örneğin 1/8 + 2/8 = 3/8.'
  }
};

// Uydurma örnek öğrenciler ve başlangıç teslimleri (gerçek kişi verisi yok)
const SAMPLE_STUDENTS = {
  101: 'Örnek Öğrenci 1',
  102: 'Örnek Öğrenci 2'
};

const SEED_ATTEMPTS = {
  [DEFAULT_LESSON_ID]: [
    {
      studentNo: '101',
      name: 'Örnek Öğrenci 1',
      level: 'basic',
      answers: { q1: 1, q2: 2, q3: 0 },
      submittedAt: '2026-01-01T09:10:00.000Z'
    },
    {
      studentNo: '102',
      name: 'Örnek Öğrenci 2',
      level: 'advanced',
      answers: { q1: 1, q2: 0, q3: 0 },
      submittedAt: '2026-01-01T09:12:00.000Z'
    }
  ],
  [SECOND_LESSON_ID]: [
    {
      studentNo: '101',
      name: 'Örnek Öğrenci 1',
      level: 'standard',
      answers: { q1: 1, q2: 2, q3: 0 },
      submittedAt: '2026-01-01T09:20:00.000Z'
    }
  ]
};

const ERROR_MESSAGES = {
  invalid_lesson: 'Ders metnini ve düzey bilgilerini kontrol edin.',
  incomplete_levels: 'Yayımlamak için üç düzeyin de içeriğini tamamlayın.',
  not_published: 'Bu ders henüz yayımlanmadı.',
  invalid_level: 'Lütfen geçerli bir çalışma düzeyi seçin.',
  invalid_answers: 'Lütfen her soru için geçerli bir seçenek işaretleyin.',
  invalid_student: 'Öğrenci numarası 1-12 rakam, ad soyad 2-60 karakter olmalı.',
  student_mismatch: 'Öğrenci numarası ile isim uyuşmuyor.',
  not_found: 'İstenen ders veya deneme bulunamadı.',
  forbidden: 'Bu işlem için yetkiniz yok.',
  unauthorized: 'Bu işlem için oturum açmanız gerekiyor.',
  invalid_session: 'Oturum bilgisi geçersiz.',
  no_fraction_sum: 'Metinde kesir toplaması bulunamadı.',
  conflicting_sums: 'Tek bir işlem bırakın.',
  wrong_result: 'Tahtadaki sonuç hatalı görünüyor, metni kontrol edin.'
};

let memoryState = null;
let memoryOnly = false;

function fail(code, message = ERROR_MESSAGES[code]) {
  throw new ApiError(code, message);
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function filled(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function createId(prefix) {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }

  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    const token = Array.from(bytes, byte =>
      byte.toString(16).padStart(2, '0')
    ).join('');

    return `${prefix}-${token}`;
  }

  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function copyLevels(levels) {
  return {
    basic: levels.basic,
    standard: levels.standard,
    advanced: levels.advanced
  };
}

function validateLevels(levels) {
  if (
    !isRecord(levels) ||
    !LEVELS.every(level => hasOwn(levels, level) && typeof levels[level] === 'string')
  ) {
    fail('invalid_lesson');
  }

  return copyLevels(levels);
}

function publicQuestions() {
  return QUESTIONS.map(({ id, text, choices }) => ({
    id,
    text,
    choices: [...choices]
  }));
}

// ---------------------------------------------------------------------------
// Öğrenci doğrulama
// ---------------------------------------------------------------------------

function normalizeStudentNo(value) {
  let text;

  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    text = String(value);
  } else if (typeof value === 'string') {
    text = value.trim();
  } else {
    fail('invalid_student');
  }

  if (!/^[0-9]{1,12}$/.test(text)) {
    fail('invalid_student');
  }

  return text;
}

function normalizeName(value) {
  if (typeof value !== 'string') {
    fail('invalid_student');
  }

  const name = value.trim().replace(/\s+/g, ' ');

  if (name.length < 2 || name.length > 60) {
    fail('invalid_student');
  }

  return name;
}

function sameName(a, b) {
  return a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');
}

function compareStudentNo(a, b) {
  return Number(a) - Number(b) || (a < b ? -1 : a > b ? 1 : 0);
}

function validStoredStudent(value) {
  if (!isRecord(value)) {
    return null;
  }

  try {
    return {
      studentNo: normalizeStudentNo(value.studentNo),
      name: normalizeName(value.name)
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Durum
// ---------------------------------------------------------------------------

function seedLesson(template, now) {
  return {
    id: template.id,
    subject: template.subject,
    text: template.text,
    levels: copyLevels(template.levels),
    source: template.source,
    status: 'published',
    createdAt: now,
    publishedAt: now
  };
}

function seedAttempts(lessonId) {
  return (SEED_ATTEMPTS[lessonId] ?? []).map(item => ({
    id: `seed-${lessonId}-${item.studentNo}`,
    lessonId,
    studentNo: item.studentNo,
    name: item.name,
    level: item.level,
    answers: { ...item.answers },
    submittedAt: item.submittedAt
  }));
}

function createInitialState() {
  const now = new Date().toISOString();

  return {
    sessions: {},
    storedStudent: null,
    students: { ...SAMPLE_STUDENTS },
    activeLessonId: DEFAULT_LESSON_ID,
    lessons: [seedLesson(DEMO_LESSON, now), seedLesson(SECOND_LESSON, now)],
    attempts: [
      ...seedAttempts(DEFAULT_LESSON_ID),
      ...seedAttempts(SECOND_LESSON_ID)
    ]
  };
}

function validAnswers(answers) {
  return (
    isRecord(answers) &&
    Reflect.ownKeys(answers).length === QUESTIONS.length &&
    QUESTIONS.every(({ id, choices }) =>
      hasOwn(answers, id) &&
      Number.isInteger(answers[id]) &&
      answers[id] >= 0 &&
      answers[id] < choices.length
    )
  );
}

function validStoredLesson(lesson) {
  return (
    isRecord(lesson) &&
    filled(lesson.id) &&
    filled(lesson.text) &&
    isRecord(lesson.levels) &&
    LEVELS.every(level => typeof lesson.levels[level] === 'string') &&
    (typeof lesson.source === 'string' || lesson.source === null) &&
    filled(lesson.createdAt) &&
    (
      (lesson.status === 'draft' && lesson.publishedAt === null) ||
      (
        lesson.status === 'published' &&
        filled(lesson.publishedAt) &&
        LEVELS.every(level => filled(lesson.levels[level]))
      )
    )
  );
}

function validStoredAttempt(attempt) {
  return (
    isRecord(attempt) &&
    filled(attempt.id) &&
    filled(attempt.lessonId) &&
    /^[0-9]{1,12}$/.test(String(attempt.studentNo)) &&
    typeof attempt.name === 'string' &&
    LEVELS.includes(attempt.level) &&
    (
      (attempt.answers === null && attempt.submittedAt === null) ||
      (validAnswers(attempt.answers) && filled(attempt.submittedAt))
    )
  );
}

function restoreState(value) {
  if (
    !isRecord(value) ||
    !Array.isArray(value.lessons) ||
    !Array.isArray(value.attempts)
  ) {
    return createInitialState();
  }

  const lessons = value.lessons
    .filter(validStoredLesson)
    .map(lesson => ({
      ...lesson,
      subject: filled(lesson.subject) ? lesson.subject : DEFAULT_SUBJECT
    }));

  if (!lessons.some(lesson => lesson.status === 'published')) {
    return createInitialState();
  }

  const sessions = {};

  if (isRecord(value.sessions)) {
    for (const role of ['teacher', 'student']) {
      if (filled(value.sessions[role])) {
        sessions[role] = value.sessions[role];
      }
    }
  }

  const attempts = value.attempts
    .filter(attempt =>
      validStoredAttempt(attempt) &&
      lessons.some(lesson => lesson.id === attempt.lessonId)
    )
    .map(attempt => ({ ...attempt, studentNo: String(attempt.studentNo) }));

  const students = { ...SAMPLE_STUDENTS };

  if (isRecord(value.students)) {
    for (const [no, name] of Object.entries(value.students)) {
      const record = validStoredStudent({ studentNo: no, name });

      if (record) {
        students[record.studentNo] = record.name;
      }
    }
  }

  for (const attempt of attempts) {
    if (!hasOwn(students, attempt.studentNo)) {
      students[attempt.studentNo] = attempt.name;
    }
  }

  const activeLesson =
    lessons.find(lesson =>
      lesson.id === value.activeLessonId && lesson.status === 'published'
    ) ??
    lessons.find(lesson =>
      lesson.id === DEFAULT_LESSON_ID && lesson.status === 'published'
    ) ??
    lessons.find(lesson => lesson.status === 'published');

  return {
    sessions,
    storedStudent: validStoredStudent(value.storedStudent),
    students,
    lessons,
    activeLessonId: activeLesson.id,
    attempts
  };
}

function saveState(state) {
  memoryState = state;

  if (memoryOnly) {
    return;
  }

  try {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    memoryOnly = true;
  }
}

function loadState() {
  if (memoryOnly) {
    memoryState ??= createInitialState();
    return memoryState;
  }

  let raw;

  try {
    raw = globalThis.localStorage.getItem(STORAGE_KEY);
  } catch {
    memoryOnly = true;
    memoryState ??= createInitialState();
    return memoryState;
  }

  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      const state = restoreState(parsed);

      memoryState = state;

      if (JSON.stringify(state) !== raw) {
        saveState(state);
      }

      return state;
    } catch {
      const state = createInitialState();
      saveState(state);
      return state;
    }
  }

  const state = createInitialState();
  saveState(state);
  return state;
}

function findLesson(state, lessonId) {
  const lesson = state.lessons.find(item => item.id === lessonId);

  if (!lesson) {
    fail('not_found');
  }

  return lesson;
}

function defaultPublishedLesson(state) {
  return (
    state.lessons.find(lesson =>
      lesson.id === state.activeLessonId && lesson.status === 'published'
    ) ??
    state.lessons.find(lesson =>
      lesson.id === DEFAULT_LESSON_ID && lesson.status === 'published'
    ) ??
    state.lessons.find(lesson => lesson.status === 'published')
  );
}

function resolveActiveLesson(state, lessonId) {
  if (filled(lessonId)) {
    const requested = state.lessons.find(lesson => lesson.id === lessonId);

    if (requested) {
      return requested;
    }
  }

  const active = defaultPublishedLesson(state);

  if (active) {
    return active;
  }

  const lesson = seedLesson(DEMO_LESSON, new Date().toISOString());

  if (state.lessons.some(item => item.id === lesson.id)) {
    lesson.id = createId('demo');
  }

  state.lessons.push(lesson);
  state.activeLessonId = lesson.id;
  saveState(state);

  return lesson;
}

function lessonTitle(text) {
  const firstLine = text.split(/\r?\n/).find(line => line.trim()) ?? '';
  return firstLine.trim().slice(0, 80);
}

function isCompleted(state, lesson) {
  const student = state.storedStudent;

  return Boolean(
    student &&
    state.attempts.some(attempt =>
      attempt.lessonId === lesson.id &&
      attempt.studentNo === student.studentNo &&
      attempt.answers !== null
    )
  );
}

function publicLesson(state, lesson) {
  return {
    id: lesson.id,
    subject: lesson.subject,
    title: lessonTitle(lesson.text),
    text: lesson.text,
    levels: copyLevels(lesson.levels),
    source: lesson.source,
    status: lesson.status,
    createdAt: lesson.createdAt,
    publishedAt: lesson.publishedAt,
    completed: isCompleted(state, lesson)
  };
}

function ensureSession(state, role) {
  if (role !== 'teacher' && role !== 'student') {
    fail('invalid_session');
  }

  if (!filled(state.sessions[role])) {
    state.sessions[role] = createId(role);
    saveState(state);
  }

  return state.sessions[role];
}

// Öğretmen oturumu isteğe bağlı verilirse doğrulanır.
function requireTeacher(state, sessionId) {
  if (sessionId === undefined) {
    return;
  }

  if (!filled(sessionId)) {
    fail('invalid_session');
  }

  if (sessionId !== state.sessions.teacher) {
    fail('unauthorized');
  }
}

// Geçici mock değerlendirme — API bağlandığında sunucuya taşınacak
function assess(answers) {
  if (!validAnswers(answers)) {
    fail('invalid_answers');
  }

  let score = 0;
  let support = null;

  for (const { id } of QUESTIONS) {
    const rule = SERVER_ONLY[id];

    if (answers[id] === rule.answer) {
      score += 1;
    } else if (support === null) {
      support = {
        questionId: id,
        text: rule.support
      };
    }
  }

  return {
    score,
    total: QUESTIONS.length,
    support
  };
}

// ---------------------------------------------------------------------------
// Tahta metni matematik doğrulaması (tam rasyonel aritmetik)
// ---------------------------------------------------------------------------

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;

  while (b !== 0n) {
    [a, b] = [b, a % b];
  }

  return a;
}

function rational(n, d = 1n) {
  if (d === 0n) {
    throw new Error('zero denominator');
  }

  if (d < 0n) {
    n = -n;
    d = -d;
  }

  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}

function sameValue(a, b) {
  return a.n === b.n && a.d === b.d;
}

function tokenize(text) {
  const source = text
    .replace(/[×·]/g, '*')
    .replace(/[−–—]/g, '-')
    .replace(/(\d)\s*:\s*(?=\d)/g, '$1÷');

  const pattern = /(\d{1,15})\s*\/\s*(\d{1,15})|(\d{1,15})|([+\-*÷()=])/y;
  const runs = [];
  let current = [];
  let index = 0;

  const flush = () => {
    if (current.length > 0) {
      runs.push(current);
      current = [];
    }
  };

  while (index < source.length) {
    if (/\s/.test(source[index])) {
      index += 1;
      continue;
    }

    pattern.lastIndex = index;
    const match = pattern.exec(source);

    if (!match) {
      flush();
      index += 1;
      continue;
    }

    if (match[1] !== undefined) {
      current.push({ kind: 'frac', value: [BigInt(match[1]), BigInt(match[2])] });
    } else if (match[3] !== undefined) {
      current.push({ kind: 'int', value: [BigInt(match[3]), 1n] });
    } else {
      current.push({ kind: 'op', value: match[4] });
    }

    index = pattern.lastIndex;
  }

  flush();

  return runs.map(run => {
    let start = 0;
    let end = run.length;

    while (start < end && run[start].kind === 'op' && run[start].value !== '(') {
      start += 1;
    }

    while (end > start && run[end - 1].kind === 'op' && run[end - 1].value !== ')') {
      end -= 1;
    }

    return run.slice(start, end);
  });
}

function evaluateTokens(tokens) {
  let position = 0;

  const peekOp = () =>
    tokens[position]?.kind === 'op' ? tokens[position].value : null;

  function factor() {
    const token = tokens[position];

    if (!token) {
      throw new Error('unexpected end');
    }

    if (token.kind === 'int' || token.kind === 'frac') {
      position += 1;
      return rational(token.value[0], token.value[1]);
    }

    if (token.value === '(') {
      position += 1;
      const inner = expression();

      if (peekOp() !== ')') {
        throw new Error('missing paren');
      }

      position += 1;
      return inner;
    }

    throw new Error('unexpected token');
  }

  function term() {
    let value = factor();

    for (let op = peekOp(); op === '*' || op === '÷'; op = peekOp()) {
      position += 1;
      const right = factor();

      value = op === '*'
        ? rational(value.n * right.n, value.d * right.d)
        : rational(value.n * right.d, value.d * right.n);
    }

    return value;
  }

  function expression() {
    let value = term();

    for (let op = peekOp(); op === '+' || op === '-'; op = peekOp()) {
      position += 1;
      const right = term();

      value = op === '+'
        ? rational(value.n * right.d + right.n * value.d, value.d * right.d)
        : rational(value.n * right.d - right.n * value.d, value.d * right.d);
    }

    return value;
  }

  const result = expression();

  if (position !== tokens.length) {
    throw new Error('trailing tokens');
  }

  return result;
}

function tryEvaluate(tokens) {
  if (tokens.length === 0) {
    return null;
  }

  try {
    return evaluateTokens(tokens);
  } catch {
    return null;
  }
}

function verifyBoardText(text) {
  const sums = [];
  let wrong = false;

  for (const run of tokenize(text)) {
    const sides = [[]];

    for (const token of run) {
      if (token.kind === 'op' && token.value === '=') {
        sides.push([]);
      } else {
        sides[sides.length - 1].push(token);
      }
    }

    const values = sides.map(tryEvaluate);

    if (values.some(value => value === null)) {
      continue;
    }

    sides.forEach((side, index) => {
      const hasFraction = side.some(token => token.kind === 'frac');
      const hasPlus = side.some(token => token.kind === 'op' && token.value === '+');

      if (hasFraction && hasPlus) {
        sums.push(values[index]);
      }
    });

    if (values.some(value => !sameValue(value, values[0]))) {
      wrong = true;
    }
  }

  if (sums.length === 0) {
    fail('no_fraction_sum');
  }

  if (sums.some(value => !sameValue(value, sums[0]))) {
    fail('conflicting_sums');
  }

  if (wrong) {
    fail('wrong_result');
  }
}

// ---------------------------------------------------------------------------
// Oturum ve öğrenci profili
// ---------------------------------------------------------------------------

export async function getOrCreateSessionId(role) {
  const state = loadState();
  return ensureSession(state, role);
}

export function getStoredStudentProfile() {
  const student = loadState().storedStudent;
  return student ? { studentNo: student.studentNo, name: student.name } : null;
}

export function clearStoredStudentProfile() {
  const state = loadState();

  if (state.storedStudent !== null) {
    state.storedStudent = null;
    saveState(state);
  }

  return null;
}

export function resetStudentDemoSession() {
  return clearStoredStudentProfile();
}

// ---------------------------------------------------------------------------
// Tahta içeriği
// ---------------------------------------------------------------------------

export async function extractBoardTextFromImage(file) {
  if (
    !file ||
    typeof file.type !== 'string' ||
    !/^image\/[a-z0-9.+-]+$/i.test(file.type)
  ) {
    fail('invalid_lesson', 'Lütfen geçerli bir görsel dosyası seçin.');
  }

  if (!Number.isSafeInteger(file.size) || file.size <= 0) {
    fail('invalid_lesson', 'Seçilen görsel boş veya dosya boyutu geçersiz.');
  }

  if (file.size > MAX_IMAGE_BYTES) {
    fail('invalid_lesson', 'Görsel boyutu en fazla 10 MB olabilir.');
  }

  await delay(EXTRACT_DELAY_MS);

  return {
    text: '',
    needsReview: true,
    source: 'image',
    fileName: filled(file.name) ? file.name : 'tahta-gorseli',
    sizeBytes: file.size
  };
}

export async function generateLevelsFromText(text) {
  await delay(GENERATE_DELAY_MS);

  if (!filled(text)) {
    fail('invalid_lesson', 'Önce tahta metnini girin.');
  }

  verifyBoardText(text);

  return {
    levels: copyLevels(DEMO_LESSON.levels),
    source: 'sample'
  };
}

export async function listDemoLessonPreset() {
  return {
    subject: DEMO_LESSON.subject,
    text: DEMO_LESSON.text,
    source: DEMO_LESSON.source,
    levels: copyLevels(DEMO_LESSON.levels)
  };
}

// ---------------------------------------------------------------------------
// Dersler
// ---------------------------------------------------------------------------

export async function listLessons() {
  const state = loadState();

  const lessons = state.lessons
    .map((lesson, order) => ({ lesson, order }))
    .sort((a, b) =>
      (a.lesson.createdAt < b.lesson.createdAt ? 1 : a.lesson.createdAt > b.lesson.createdAt ? -1 : 0) ||
      a.order - b.order
    )
    .map(({ lesson }) => {
      const { levels, ...rest } = publicLesson(state, lesson);
      return rest;
    });

  return { lessons };
}

export async function getActiveLesson(lessonId) {
  const state = loadState();
  return publicLesson(state, resolveActiveLesson(state, lessonId));
}

export async function createLesson(options = {}) {
  if (!isRecord(options)) {
    fail('invalid_lesson');
  }

  const { text, levels, source = null } = options;
  const subject = filled(options.subject) ? options.subject.trim() : DEFAULT_SUBJECT;

  if (!filled(text) || (source !== null && typeof source !== 'string')) {
    fail('invalid_lesson');
  }

  const validatedLevels = validateLevels(levels);
  const state = loadState();

  const lesson = {
    id: createId('lesson'),
    subject,
    text: text.trim(),
    levels: validatedLevels,
    source,
    status: 'draft',
    createdAt: new Date().toISOString(),
    publishedAt: null
  };

  state.lessons.push(lesson);
  saveState(state);

  return {
    id: lesson.id,
    subject: lesson.subject,
    text: lesson.text,
    levels: copyLevels(lesson.levels),
    source: lesson.source,
    status: lesson.status
  };
}

export async function updateLessonLevels(options = {}) {
  const { lessonId, subject, text, levels, source } = isRecord(options) ? options : {};
  const state = loadState();
  const lesson = findLesson(state, lessonId);

  if (!filled(text)) {
    fail('invalid_lesson');
  }

  if (source !== undefined && source !== null && typeof source !== 'string') {
    fail('invalid_lesson');
  }

  const validatedLevels = validateLevels(levels);
  const nextText = text.trim();
  const nextSubject = filled(subject) ? subject.trim() : lesson.subject;
  const nextSource = source === undefined ? lesson.source : source;

  const changed =
    lesson.text !== nextText ||
    lesson.subject !== nextSubject ||
    lesson.source !== nextSource ||
    LEVELS.some(level => lesson.levels[level] !== validatedLevels[level]);

  if (changed) {
    lesson.text = nextText;
    lesson.subject = nextSubject;
    lesson.source = nextSource;
    lesson.levels = validatedLevels;
    lesson.status = 'draft';
    lesson.publishedAt = null;

    if (state.activeLessonId === lesson.id) {
      const fallback = state.lessons.find(item =>
        item.id !== lesson.id && item.status === 'published'
      );

      state.activeLessonId = fallback?.id ?? null;
      resolveActiveLesson(state);
    }

    saveState(state);
  }

  return publicLesson(state, lesson);
}

export async function publishLesson({ lessonId } = {}) {
  const state = loadState();
  const lesson = findLesson(state, lessonId);

  if (!LEVELS.every(level => filled(lesson.levels[level]))) {
    fail('incomplete_levels');
  }

  if (lesson.status !== 'published') {
    lesson.status = 'published';
    lesson.publishedAt = new Date().toISOString();
    state.activeLessonId = lesson.id;

    saveState(state);
  }

  return {
    id: lesson.id,
    levels: [...LEVELS],
    status: 'published',
    publishedAt: lesson.publishedAt
  };
}

// ---------------------------------------------------------------------------
// Öğrenci denemeleri
// ---------------------------------------------------------------------------

export async function openAttempt({ lessonId, studentNo, name, level } = {}) {
  if (!LEVELS.includes(level)) {
    fail('invalid_level');
  }

  const no = normalizeStudentNo(studentNo);
  const cleanName = normalizeName(name);

  const state = loadState();
  const lesson = findLesson(state, lessonId);

  if (lesson.status !== 'published') {
    fail('not_published');
  }

  let registeredName = hasOwn(state.students, no) ? state.students[no] : null;

  if (registeredName === null) {
    state.students[no] = cleanName;
    registeredName = cleanName;
  } else if (!sameName(registeredName, cleanName)) {
    fail('student_mismatch');
  }

  state.storedStudent = { studentNo: no, name: registeredName };

  let attempt = state.attempts.find(item =>
    item.lessonId === lesson.id && item.studentNo === no
  );

  if (!attempt) {
    attempt = {
      id: createId('attempt'),
      lessonId: lesson.id,
      studentNo: no,
      name: registeredName,
      level,
      answers: null,
      submittedAt: null
    };

    state.attempts.push(attempt);
  }

  saveState(state);

  return {
    attemptId: attempt.id,
    level: attempt.level,
    material: lesson.levels[attempt.level],
    questions: publicQuestions(),
    result: attempt.answers === null ? null : assess(attempt.answers)
  };
}

export async function submitAttempt({ attemptId, studentNo, answers } = {}) {
  const state = loadState();
  const attempt = state.attempts.find(item => item.id === attemptId);

  if (!attempt) {
    fail('not_found');
  }

  const no = normalizeStudentNo(studentNo);

  if (attempt.studentNo !== no) {
    fail('forbidden');
  }

  if (attempt.answers !== null) {
    return assess(attempt.answers);
  }

  if (!validAnswers(answers)) {
    fail('invalid_answers');
  }

  const submittedAnswers = Object.fromEntries(
    QUESTIONS.map(({ id }) => [id, answers[id]])
  );

  const result = assess(submittedAnswers);

  attempt.answers = submittedAnswers;
  attempt.submittedAt = new Date().toISOString();
  saveState(state);

  return result;
}

// ---------------------------------------------------------------------------
// Sınıf özeti ve bireysel ilerleme
// ---------------------------------------------------------------------------

function collectSubmissions(state, lesson, preset) {
  const toItem = attempt => ({
    studentNo: attempt.studentNo,
    name: attempt.name,
    level: attempt.level,
    answers: attempt.answers,
    submittedAt: attempt.submittedAt
  });

  let items;

  switch (preset) {
    case 'empty':
      items = [];
      break;

    case 'sample':
      items = seedAttempts(DEFAULT_LESSON_ID).map(toItem);
      break;

    case 'all-correct':
      items = seedAttempts(DEFAULT_LESSON_ID).map(attempt => ({
        ...toItem(attempt),
        answers: Object.fromEntries(
          QUESTIONS.map(({ id }) => [id, SERVER_ONLY[id].answer])
        )
      }));
      break;

    case 'live':
    default:
      items = state.attempts
        .filter(attempt =>
          attempt.lessonId === lesson.id && attempt.answers !== null
        )
        .map(toItem);
      break;
  }

  return items.sort((a, b) => compareStudentNo(a.studentNo, b.studentNo));
}

function lessonForSummary(state, lessonId) {
  return lessonId === undefined || lessonId === null || lessonId === ''
    ? resolveActiveLesson(state)
    : findLesson(state, lessonId);
}

function studentDetail(item) {
  const result = assess(item.answers);

  const questions = QUESTIONS.map(({ id, text, choices }) => {
    const rule = SERVER_ONLY[id];
    const objective = OBJECTIVES.find(entry => entry.id === rule.objective);
    const selectedIndex = item.answers[id];

    return {
      questionId: id,
      text,
      selectedIndex,
      selectedChoice: choices[selectedIndex],
      objective: { id: objective.id, label: objective.label },
      correct: selectedIndex === rule.answer
    };
  });

  const missingObjectives = questions
    .filter(question => !question.correct)
    .map(question => ({ ...question.objective }));

  return {
    studentNo: item.studentNo,
    name: item.name,
    level: item.level,
    score: result.score,
    total: result.total,
    submittedAt: item.submittedAt,
    questions,
    missingObjectives,
    support: result.support
  };
}

export async function getSummary({ lessonId, preset = 'live', sessionId } = {}) {
  const state = loadState();
  requireTeacher(state, sessionId);

  const lesson = lessonForSummary(state, lessonId);
  const submissions = collectSubmissions(state, lesson, preset);
  const completed = submissions.length;

  const objectives = OBJECTIVES.map(({ id, label }) => ({
    id,
    label,
    correct: 0,
    total: 0,
    percent: null
  }));

  const objectiveById = new Map(
    objectives.map(objective => [objective.id, objective])
  );

  for (const { answers } of submissions) {
    for (const { id } of QUESTIONS) {
      const rule = SERVER_ONLY[id];
      const objective = objectiveById.get(rule.objective);

      objective.total += 1;

      if (answers[id] === rule.answer) {
        objective.correct += 1;
      }
    }
  }

  for (const objective of objectives) {
    objective.percent = objective.total === 0
      ? null
      : Math.round((objective.correct * 100) / objective.total);
  }

  let recommendation = null;
  let message;

  if (completed === 0) {
    message = 'Henüz teslim yok';
  } else if (objectives.every(objective => objective.correct === objective.total)) {
    message = 'Tekrar gerekmiyor';
  } else {
    let lowest = null;

    for (const objective of objectives) {
      if (objective.total === 0) {
        continue;
      }

      if (
        lowest === null ||
        objective.correct * lowest.total < lowest.correct * objective.total
      ) {
        lowest = objective;
      }
    }

    recommendation = {
      id: lowest.id,
      label: lowest.label
    };

    message = 'Tekrar önerisi: ' + recommendation.label;
  }

  const students = submissions.map(item => {
    const { score, total } = assess(item.answers);

    return {
      studentNo: item.studentNo,
      name: item.name,
      level: item.level,
      score,
      total
    };
  });

  return {
    completed,
    objectives,
    students,
    recommendation,
    message
  };
}

export async function getStudentDetails({ lessonId, preset = 'live', sessionId } = {}) {
  const state = loadState();
  requireTeacher(state, sessionId);

  const lesson = lessonForSummary(state, lessonId);
  const students = collectSubmissions(state, lesson, preset).map(studentDetail);

  return {
    lessonId: lesson.id,
    completed: students.length,
    students
  };
}

export async function getStudentDetail({ lessonId, studentNo, preset = 'live', sessionId } = {}) {
  const no = normalizeStudentNo(studentNo);
  const { students } = await getStudentDetails({ lessonId, preset, sessionId });
  const detail = students.find(student => student.studentNo === no);

  if (!detail) {
    fail('not_found');
  }

  return detail;
}
