import {
  API_MODE,
  ApiError,
  getActiveLesson,
  getStoredStudentProfile,
  clearStoredStudentProfile,
  resetStudentDemoSession,
  openAttempt,
  submitAttempt
} from './api.js';

const LEVELS = Object.freeze({
  basic: 'Temel',
  standard: 'Standart',
  advanced: 'İleri'
});

const byId = id => document.getElementById(id);

const ui = {
  mode: byId('mode-badge'),
  studentLink: byId('student-link'),
  navReport: byId('nav-report'),
  main: byId('main-content'),
  pageTitle: byId('page-title'),
  notifications: byId('notifications'),
  errors: byId('error-area'),
  loading: byId('loading'),
  retryArea: byId('retry-area'),
  retry: byId('retry-button'),
  authSection: byId('auth-section'),
  authTitle: byId('auth-title'),
  authForm: byId('auth-form'),
  studentNo: byId('student-no-input'),
  studentNoHint: byId('student-no-hint'),
  studentName: byId('student-name-input'),
  studentNameHint: byId('student-name-hint'),
  authError: byId('auth-error'),
  authSubmit: byId('auth-submit'),
  authPrivacy: byId('auth-privacy'),
  lessonHeader: byId('lesson-header'),
  lessonTitle: byId('lesson-title'),
  levelBadge: byId('level-badge'),
  resetArea: byId('reset-area'),
  reset: byId('reset-button'),
  studentChip: byId('student-chip'),
  switchStudent: byId('switch-student-btn'),
  selection: byId('level-selection'),
  selectionTitle: byId('selection-title'),
  levelButtons: [...document.querySelectorAll('button[data-level]')],
  materialSection: byId('material-section'),
  materialTitle: byId('material-title'),
  material: byId('material-text'),
  fraction: byId('fraction-example'),
  fractionTitle: byId('fraction-title'),
  fractionDescription: byId('fraction-description'),
  quizSection: byId('quiz-section'),
  quizTitle: byId('quiz-title'),
  form: byId('quiz-form'),
  instructions: byId('quiz-instructions'),
  questions: byId('questions'),
  progress: byId('quiz-progress'),
  progressText: byId('progress-text'),
  progressFill: byId('progress-fill'),
  quizMessage: byId('quiz-message'),
  submit: byId('submit-button'),
  resultSection: byId('result-section'),
  resultTitle: byId('result-title'),
  score: byId('result-score'),
  success: byId('success-area'),
  review: byId('review-area'),
  reviewText: byId('review-text'),
  resultReport: byId('result-report'),
  restart: byId('restart-button')
};

let lesson = null;
let student = null;
let attempt = null;
let groups = [];
let busy = false;
let submitted = false;
let pendingLevel = null;

const defaultInstructions = ui.instructions.textContent.trim();
const defaultSubmitText = ui.submit.textContent.trim();
const defaultAuthText = ui.authSubmit.textContent.trim();

function validLevel(value) {
  return typeof value === 'string' && Object.hasOwn(LEVELS, value);
}

function normalizeName(value) {
  return value.trim().replace(/\s+/gu, ' ');
}

function validStudentNo(value) {
  return typeof value === 'string' && /^[0-9]{1,12}$/u.test(value);
}

function validName(value) {
  return typeof value === 'string' &&
    value.length >= 2 &&
    value.length <= 60;
}

function validProfile(profile) {
  return profile !== null &&
    typeof profile === 'object' &&
    validStudentNo(profile.studentNo) &&
    typeof profile.name === 'string' &&
    validName(normalizeName(profile.name));
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);

  if (className) {
    element.className = className;
  }

  if (text !== undefined) {
    element.textContent = text;
  }

  return element;
}

function alertMessage(container, message, variant = 'info') {
  container.append(
    createElement('p', `alert alert-${variant}`, message)
  );
}

function notify(message, variant = 'info') {
  alertMessage(ui.notifications, message, variant);
}

function errorMessage(error) {
  if (!(error instanceof ApiError)) {
    return 'İşlem tamamlanamadı. Lütfen tekrar dene.';
  }

  switch (error.code) {
    case 'invalid_student':
      return 'Öğrenci numarası 1–12 rakamdan, ad soyad ise 2–60 karakterden oluşmalıdır.';

    case 'student_mismatch':
      return 'Öğrenci numarası ile isim uyuşmuyor.';

    case 'not_found':
      return 'Ders veya çalışma bulunamadı. Bağlantıyı kontrol et.';

    case 'not_published':
      return 'Bu ders henüz yayımlanmadı. Öğretmeninden yeni bir bağlantı iste.';

    case 'invalid_level':
      return 'Lütfen geçerli bir çalışma düzeyi seç.';

    case 'invalid_answers':
      return 'Lütfen her soru için bir seçenek işaretle.';

    case 'invalid_session':
      return 'Oturumun geçerli değil. Lütfen yeniden giriş yap.';

    case 'forbidden':
      return 'Bu çalışmaya erişilemiyor. Öğrenci bilgilerini kontrol et.';

    case 'invalid_lesson':
    case 'incomplete_levels':
      return 'Ders içeriği henüz hazır değil. Lütfen daha sonra tekrar dene.';

    case 'storage_error':
    case 'storage_unavailable':
      return 'Bilgiler kaydedilemedi. Tarayıcının depolama ayarlarını kontrol et.';

    default:
      return 'İşlem tamamlanamadı. Lütfen tekrar dene.';
  }
}

function showError(error, container = ui.errors) {
  container.replaceChildren();
  alertMessage(container, errorMessage(error), 'danger');
}

function setBusy(value) {
  busy = value;

  ui.authForm.setAttribute('aria-busy', String(value));
  ui.form.setAttribute('aria-busy', String(value));

  ui.studentNo.disabled = value;
  ui.studentName.disabled = value;
  ui.authSubmit.disabled = value;
  ui.switchStudent.disabled = value;
  ui.retry.disabled = value;
  ui.reset.disabled = value;
  ui.restart.disabled = value;
  ui.submit.disabled = value || submitted;

  for (const button of ui.levelButtons) {
    button.disabled = value;
  }

  for (const group of groups) {
    group.fieldset.disabled = value || submitted;
  }
}

function clearAuthErrors() {
  ui.authError.replaceChildren();

  ui.studentNo.removeAttribute('aria-invalid');
  ui.studentName.removeAttribute('aria-invalid');

  ui.studentNo.setAttribute('aria-describedby', ui.studentNoHint.id);
  ui.studentName.setAttribute('aria-describedby', ui.studentNameHint.id);
}

function markInvalid(input, hint) {
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', `${hint.id} ${ui.authError.id}`);
}

function validateStudent() {
  clearAuthErrors();

  const studentNo = ui.studentNo.value.trim();
  const name = normalizeName(ui.studentName.value);

  let firstInvalid = null;

  if (!validStudentNo(studentNo)) {
    markInvalid(ui.studentNo, ui.studentNoHint);

    alertMessage(
      ui.authError,
      'Öğrenci numaranı yalnızca rakam kullanarak 1–12 haneli olarak gir.',
      'danger'
    );

    firstInvalid = ui.studentNo;
  }

  if (!validName(name)) {
    markInvalid(ui.studentName, ui.studentNameHint);

    alertMessage(
      ui.authError,
      'Adını ve soyadını 2–60 karakter arasında yaz.',
      'danger'
    );

    firstInvalid ??= ui.studentName;
  }

  if (firstInvalid) {
    firstInvalid.focus();
    return null;
  }

  ui.studentNo.value = studentNo;
  ui.studentName.value = name;

  return { studentNo, name };
}

function readParameters() {
  const params = new URLSearchParams(window.location.search);
  const lessons = params.getAll('lesson');
  const levels = params.getAll('level');

  const requestedLesson = lessons.length === 1
    ? lessons[0].trim()
    : '';

  const requestedLevel = levels.length === 1
    ? levels[0]
    : null;

  const lessonId = requestedLesson.length > 0 &&
    requestedLesson.length <= 256 &&
    !/[\u0000-\u001F\u007F]/u.test(requestedLesson)
    ? requestedLesson
    : null;

  return {
    lessonId,
    hasLesson: lessons.length > 0,
    level: validLevel(requestedLevel) ? requestedLevel : null,
    invalidLevel: levels.length > 0 && !validLevel(requestedLevel)
  };
}

function updateLinks(level = null) {
  if (!lesson) {
    return;
  }

  const studentUrl = new URL('./ogrenci.html', window.location.href);
  const reportUrl = new URL('./sinif-ozeti.html', window.location.href);

  studentUrl.searchParams.set('lesson', lesson.id);
  reportUrl.searchParams.set('lesson', lesson.id);

  if (validLevel(level)) {
    studentUrl.searchParams.set('level', level);
  }

  ui.studentLink.href = studentUrl.href;
  ui.navReport.href = reportUrl.href;
  ui.resultReport.href = reportUrl.href;

  try {
    window.history.replaceState(null, '', studentUrl.href);
  } catch {
    // The page remains usable when history updates are unavailable.
  }
}

function levelKey() {
  return `tek_tahta_student_level_v2:${JSON.stringify([
    lesson.id,
    student.studentNo
  ])}`;
}

function rememberedLevel() {
  if (!lesson || !student) {
    return null;
  }

  try {
    const value = window.localStorage.getItem(levelKey());
    return validLevel(value) ? value : null;
  } catch {
    return null;
  }
}

function rememberLevel(level) {
  if (!lesson || !student || !validLevel(level)) {
    return;
  }

  try {
    window.localStorage.setItem(levelKey(), level);
  } catch {
    // The current URL also retains the selected level.
  }
}

async function loadLesson(parameters) {
  if (parameters.lessonId) {
    try {
      const requested = await getActiveLesson(parameters.lessonId);

      if (
        requested &&
        requested.id === parameters.lessonId &&
        requested.status === 'published'
      ) {
        return requested;
      }
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        !['not_found', 'not_published'].includes(error.code)
      ) {
        throw error;
      }
    }
  }

  let fallback = null;

  try {
    fallback = await getActiveLesson('demo-kesirler');
  } catch (error) {
    if (
      !(error instanceof ApiError) ||
      !['not_found', 'not_published'].includes(error.code)
    ) {
      throw error;
    }
  }

  if (!fallback || fallback.status !== 'published') {
    fallback = await getActiveLesson();
  }

  if (!fallback || fallback.status !== 'published') {
    throw new ApiError('not_published');
  }

  const description = fallback.id === 'demo-kesirler'
    ? 'Örnek ders açıldı.'
    : 'Yayımlanmış bir ders açıldı.';

  if (parameters.hasLesson) {
    notify(
      `Bağlantıdaki derse ulaşılamadı. ${description}`,
      'warning'
    );
  } else {
    notify(`Ders bağlantısı belirtilmedi. ${description}`);
  }

  return fallback;
}

function updateProgress(count, total) {
  const percent = total > 0
    ? Math.round((count / total) * 100)
    : 0;

  ui.progressText.textContent = `${count} / ${total} soru yanıtlandı`;

  ui.progress.setAttribute('aria-valuemin', '0');
  ui.progress.setAttribute('aria-valuemax', String(total));
  ui.progress.setAttribute('aria-valuenow', String(count));
  ui.progress.setAttribute(
    'aria-valuetext',
    `${total} sorudan ${count} tanesi yanıtlandı`
  );

  ui.progressFill.style.width = `${percent}%`;
}

function clearWork() {
  attempt = null;
  groups = [];
  submitted = false;

  ui.questions.replaceChildren();
  ui.quizMessage.replaceChildren();

  ui.material.textContent = '';
  ui.materialSection.hidden = true;
  ui.fraction.hidden = true;
  ui.quizSection.hidden = true;
  ui.resultSection.hidden = true;

  ui.success.hidden = true;
  ui.review.hidden = true;
  ui.reviewText.textContent = '';
  ui.score.textContent = '';

  ui.levelBadge.hidden = true;
  ui.levelBadge.textContent = '';
  ui.resetArea.hidden = true;
  ui.restart.hidden = true;

  ui.submit.textContent = defaultSubmitText;
  ui.submit.disabled = busy;
  ui.instructions.textContent = defaultInstructions;

  updateProgress(0, 3);
}

function showAuth({ focus = false, preserveFields = false } = {}) {
  clearWork();
  clearAuthErrors();

  student = null;

  ui.loading.hidden = true;
  ui.lessonHeader.hidden = true;
  ui.selection.hidden = true;
  ui.authSection.hidden = false;
  ui.studentChip.textContent = '';
  ui.authSubmit.textContent = defaultAuthText;

  if (!preserveFields) {
    ui.authForm.reset();
    ui.studentNo.value = '';
    ui.studentName.value = '';
  }

  updateLinks(pendingLevel);

  if (focus) {
    ui.studentNo.focus();
  }
}

function showStudentHeader() {
  if (!student || !lesson) {
    return;
  }

  ui.authSection.hidden = true;
  ui.lessonHeader.hidden = false;
  ui.lessonTitle.textContent = lesson.text;
  ui.studentChip.textContent = `No: ${student.studentNo} • ${student.name}`;
}

function showSelection(focus = false) {
  clearWork();
  showStudentHeader();

  ui.loading.hidden = true;
  ui.selection.hidden = false;
  ui.resetArea.hidden = API_MODE !== 'mock' || !rememberedLevel();

  updateLinks();

  if (focus) {
    ui.selectionTitle.focus();
  }
}

function showStudentError(error, focus) {
  const previousStudent = student;

  if (previousStudent) {
    ui.studentNo.value = previousStudent.studentNo;
    ui.studentName.value = previousStudent.name;
  }

  showAuth({ preserveFields: true });
  showError(error, ui.authError);

  markInvalid(ui.studentNo, ui.studentNoHint);
  markInvalid(ui.studentName, ui.studentNameHint);

  if (focus) {
    const target = error.code === 'student_mismatch'
      ? ui.studentName
      : ui.studentNo;

    target.focus();
  }
}

function refreshChoices() {
  let count = 0;

  for (const group of groups) {
    let selected = false;

    for (const input of group.inputs) {
      input.parentElement.classList.toggle('is-selected', input.checked);

      if (input.checked) {
        selected = true;
      }
    }

    if (selected) {
      count += 1;
      group.fieldset.removeAttribute('aria-invalid');
      group.fieldset.removeAttribute('aria-describedby');
    }
  }

  updateProgress(count, groups.length);

  if (groups.length > 0 && count === groups.length) {
    ui.quizMessage.replaceChildren();
  }
}

function renderQuestions(questions) {
  const fragment = document.createDocumentFragment();

  groups = questions.map((question, index) => {
    const fieldset = createElement('fieldset', 'question-card');

    const legend = createElement(
      'legend',
      '',
      `${index + 1}. ${question.text}`
    );

    const list = createElement('div', 'choice-list');
    const inputs = [];

    fieldset.append(legend);

    question.choices.forEach((choice, choiceIndex) => {
      const label = createElement('label', 'choice-option');
      const input = document.createElement('input');
      const text = createElement('span', '', choice);

      input.type = 'radio';
      input.name = `question-${index}`;
      input.id = `question-${index}-choice-${choiceIndex}`;
      input.value = String(choiceIndex);
      input.required = true;
      input.autocomplete = 'off';

      label.htmlFor = input.id;
      label.append(input, text);
      list.append(label);
      inputs.push(input);
    });

    fieldset.append(list);
    fragment.append(fieldset);

    return {
      id: question.id,
      fieldset,
      inputs
    };
  });

  ui.questions.replaceChildren(fragment);
  refreshChoices();
}

function displayResult(result, { restored = false, focus = true } = {}) {
  submitted = true;

  ui.quizMessage.replaceChildren();
  ui.score.textContent = `${result.score} / ${result.total}`;

  for (const group of groups) {
    group.fieldset.disabled = true;
    group.fieldset.removeAttribute('aria-invalid');
    group.fieldset.removeAttribute('aria-describedby');

    for (const input of group.inputs) {
      input.disabled = true;
    }
  }

  ui.submit.disabled = true;
  ui.submit.textContent = 'Yanıtlar Gönderildi';

  ui.instructions.textContent = restored
    ? 'Bu çalışmayı daha önce tamamladın. Sonucun aşağıda. Önceki seçimlerin bu ekranda gösterilmiyor.'
    : 'Yanıtların gönderildi. Bu çalışmadaki seçimlerin artık değiştirilemez.';

  updateProgress(result.total, result.total);

  const feedback = result.support;

  ui.success.hidden = feedback != null;
  ui.review.hidden = feedback == null;
  ui.reviewText.textContent = feedback?.text ?? '';

  ui.restart.hidden = API_MODE !== 'mock';
  ui.resultSection.hidden = false;

  if (focus) {
    ui.resultTitle.focus();
  }
}

async function startAttempt(level, focus = true) {
  if (busy || !lesson || !student) {
    return;
  }

  if (!validLevel(level)) {
    notify('Lütfen aşağıdaki düzeylerden birini seç.', 'warning');
    showSelection(focus);
    return;
  }

  pendingLevel = level;

  setBusy(true);
  ui.errors.replaceChildren();
  clearAuthErrors();
  ui.loading.hidden = false;
  ui.authSubmit.textContent = 'Kontrol ediliyor…';

  let failure = null;

  try {
    const opened = await openAttempt({
      lessonId: lesson.id,
      studentNo: student.studentNo,
      name: student.name,
      level
    });

    if (!opened || !validLevel(opened.level)) {
      throw new ApiError('invalid_level');
    }

    const stored = getStoredStudentProfile();

    if (validProfile(stored) && stored.studentNo === student.studentNo) {
      student = stored;
    }

    clearWork();

    attempt = opened;
    pendingLevel = null;

    rememberLevel(attempt.level);
    updateLinks(attempt.level);
    showStudentHeader();

    const levelLabel = LEVELS[attempt.level];

    if (attempt.level !== level) {
      notify(
        `Bu derste daha önce ${levelLabel} düzeyini seçtin. Çalışmana kaldığın düzeyden devam edebilirsin.`
      );
    }

    ui.selection.hidden = true;
    ui.levelBadge.className = `badge badge-${attempt.level}`;
    ui.levelBadge.textContent = levelLabel;
    ui.levelBadge.hidden = false;
    ui.resetArea.hidden = API_MODE !== 'mock';

    ui.material.textContent = attempt.material;
    ui.fraction.hidden = !lesson.text.includes('1/2 + 1/4');

    renderQuestions(attempt.questions);

    ui.materialSection.hidden = false;
    ui.quizSection.hidden = false;

    if (attempt.result != null) {
      displayResult(attempt.result, {
        restored: true,
        focus
      });
    } else if (focus) {
      ui.materialTitle.focus();
    }
  } catch (error) {
    failure = error;
  } finally {
    ui.loading.hidden = true;
    ui.authSubmit.textContent = defaultAuthText;
    setBusy(false);
  }

  if (!failure) {
    return;
  }

  if (
    failure instanceof ApiError &&
    ['invalid_student', 'student_mismatch'].includes(failure.code)
  ) {
    showStudentError(failure, focus);
    return;
  }

  pendingLevel = null;
  showSelection(focus);
  showError(failure);
}

async function handleAuthSubmit(event) {
  event.preventDefault();

  if (busy || !lesson || ui.authSection.hidden) {
    return;
  }

  ui.errors.replaceChildren();

  const profile = validateStudent();

  if (!profile) {
    return;
  }

  student = profile;

  const level = pendingLevel ?? rememberedLevel();

  if (validLevel(level)) {
    await startAttempt(level, true);
    return;
  }

  showSelection(true);
}

function collectAnswers() {
  const entries = [];
  let firstMissing = null;

  for (const group of groups) {
    const selected = group.inputs.find(input => input.checked);

    if (!selected) {
      group.fieldset.setAttribute('aria-invalid', 'true');
      group.fieldset.setAttribute('aria-describedby', ui.quizMessage.id);

      firstMissing ??= group.inputs[0];
      continue;
    }

    group.fieldset.removeAttribute('aria-invalid');
    group.fieldset.removeAttribute('aria-describedby');

    entries.push([group.id, Number(selected.value)]);
  }

  if (firstMissing) {
    alertMessage(
      ui.quizMessage,
      'Göndermeden önce her soru için bir seçenek işaretle.',
      'warning'
    );

    firstMissing.focus();
    return null;
  }

  return Object.fromEntries(entries);
}

async function handleSubmit(event) {
  event.preventDefault();

  if (
    busy ||
    submitted ||
    !student ||
    !attempt ||
    groups.length === 0
  ) {
    return;
  }

  ui.errors.replaceChildren();
  ui.quizMessage.replaceChildren();

  const answers = collectAnswers();

  if (!answers) {
    return;
  }

  setBusy(true);
  ui.submit.textContent = 'Gönderiliyor…';

  let failure = null;

  try {
    const result = await submitAttempt({
      attemptId: attempt.attemptId,
      studentNo: student.studentNo,
      answers
    });

    attempt.result = result;
    displayResult(result);
  } catch (error) {
    failure = error;
    ui.submit.textContent = defaultSubmitText;
  } finally {
    setBusy(false);
  }

  if (!failure) {
    return;
  }

  if (
    failure instanceof ApiError &&
    ['invalid_student', 'student_mismatch'].includes(failure.code)
  ) {
    pendingLevel = attempt.level;
    showStudentError(failure, true);
    return;
  }

  showError(failure, ui.quizMessage);
}

async function switchStudent({ demo = false } = {}) {
  if (busy || !lesson || (demo && API_MODE !== 'mock')) {
    return;
  }

  setBusy(true);
  ui.errors.replaceChildren();

  try {
    if (demo) {
      await resetStudentDemoSession();
    } else {
      await clearStoredStudentProfile();
    }

    pendingLevel = null;

    ui.notifications.replaceChildren();
    showAuth();

    notify(
      demo
        ? 'Yeni demo oturumu başladı. Önceki teslimlerin korundu.'
        : 'Önceki teslimlerin korundu. Farklı bir öğrenciyle giriş yapabilirsin.',
      'success'
    );
  } catch (error) {
    showError(error);
    return;
  } finally {
    setBusy(false);
  }

  ui.studentNo.focus();
}

async function initialize() {
  if (busy) {
    return;
  }

  setBusy(true);

  lesson = null;
  student = null;
  pendingLevel = null;

  ui.notifications.replaceChildren();
  ui.errors.replaceChildren();

  clearAuthErrors();
  clearWork();

  ui.retryArea.hidden = true;
  ui.loading.hidden = false;
  ui.authSection.hidden = true;
  ui.selection.hidden = true;
  ui.lessonHeader.hidden = true;
  ui.studentChip.textContent = '';

  const parameters = readParameters();
  let initialLevel = null;

  try {
    lesson = await loadLesson(parameters);

    ui.lessonTitle.textContent = lesson.text;

    const stored = getStoredStudentProfile();

    if (parameters.invalidLevel) {
      notify(
        'Bağlantıdaki düzey geçerli değil. Aşağıdan bir çalışma düzeyi seçebilirsin.',
        'warning'
      );
    }

    pendingLevel = parameters.level;

    if (!validProfile(stored)) {
      showAuth();
      return;
    }

    student = {
      studentNo: stored.studentNo,
      name: normalizeName(stored.name)
    };

    showStudentHeader();

    initialLevel = parameters.level ?? rememberedLevel();

    if (!initialLevel) {
      showSelection();
    }
  } catch (error) {
    showError(error);

    ui.retryArea.hidden = false;
    ui.authSection.hidden = true;
    ui.lessonHeader.hidden = true;
    ui.selection.hidden = true;

    return;
  } finally {
    ui.loading.hidden = true;
    setBusy(false);
  }

  if (initialLevel) {
    await startAttempt(initialLevel, false);
  }
}

ui.mode.hidden = API_MODE !== 'mock';
ui.authForm.noValidate = true;
ui.form.noValidate = true;

ui.authForm.addEventListener('submit', handleAuthSubmit);

ui.authForm.addEventListener('input', event => {
  if (
    event.target === ui.studentNo ||
    event.target === ui.studentName
  ) {
    clearAuthErrors();
  }
});

ui.switchStudent.addEventListener('click', () => {
  void switchStudent();
});

for (const button of ui.levelButtons) {
  button.addEventListener('click', () => {
    void startAttempt(button.dataset.level);
  });
}

ui.form.addEventListener('change', event => {
  if (
    submitted ||
    busy ||
    !(event.target instanceof HTMLInputElement) ||
    event.target.type !== 'radio'
  ) {
    return;
  }

  refreshChoices();
});

ui.form.addEventListener('submit', handleSubmit);

ui.reset.addEventListener('click', () => {
  void switchStudent({ demo: true });
});

ui.restart.addEventListener('click', () => {
  void switchStudent({ demo: true });
});

ui.retry.addEventListener('click', () => {
  void initialize();
});

if (
  'serviceWorker' in navigator &&
  ['http:', 'https:'].includes(window.location.protocol)
) {
  const registerWorker = () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Registration failure does not prevent the lesson from opening.
    });
  };

  if (document.readyState === 'complete') {
    registerWorker();
  } else {
    window.addEventListener('load', registerWorker, { once: true });
  }
}

void initialize();
