import {
  API_MODE,
  ApiError,
  extractBoardTextFromImage,
  generateLevelsFromText,
  listDemoLessonPreset,
  listLessons,
  getActiveLesson,
  createLesson,
  updateLessonLevels,
  publishLesson
} from './api.js';

const $ = id => document.getElementById(id);

const LEVELS = Object.freeze(['basic', 'standard', 'advanced']);
const SHARE_LEVELS = Object.freeze([...LEVELS, 'general']);

const SOURCES = Object.freeze({
  text: 'Öğretmen metni',
  image: 'Tahta fotoğrafı',
  sample: 'Hazır örnek'
});

const BOARD_ERRORS = Object.freeze({
  wrong_result: 'Tahtadaki sonuç hatalı görünüyor, metni kontrol edin',
  no_fraction_sum: 'Metinde kesir toplaması bulunamadı',
  conflicting_sums: 'Tek bir işlem bırakın'
});

const ERROR_MESSAGES = Object.freeze({
  invalid_lesson: 'Ders bilgilerini kontrol edin.',
  incomplete_levels: 'Yayımlamak için eksik düzeyleri tamamlayın.',
  invalid_level: 'Geçerli bir düzey seçin.',
  not_found: 'Seçilen konu bulunamadı.',
  not_published: 'Bu ders henüz yayımlanmadı.',
  invalid_session: 'Oturum geçersiz. Sayfayı yenileyip tekrar deneyin.',
  unauthorized: 'Bu işlem için yetkiniz bulunmuyor.',
  forbidden: 'Bu işlem için yetkiniz bulunmuyor.',
  storage_error: 'Veriler kaydedilemedi. Tarayıcı depolama ayarlarını kontrol edin.',
  storage_unavailable: 'Tarayıcı depolama alanına erişilemiyor.',
  network_error: 'Bağlantı kurulamadı. Lütfen tekrar deneyin.',
  timeout: 'İşlem zaman aşımına uğradı. Lütfen tekrar deneyin.'
});

const BUSY_MESSAGES = Object.freeze({
  extract: 'Tahta okunuyor… İşlem 1 ila 40 saniye sürebilir.',
  generate: 'Üç düzey oluşturuluyor… İşlem 1 ila 40 saniye sürebilir.'
});

const SAMPLE_WARNING =
  'Hazır örnek her zaman 1/2 + 1/4 işlemini anlatır; tahtaya yazdığınız işlemden farklı olabilir.';

const REVIEW_WARNING = 'Metni kontrol edin veya elle yazın';
const DEFAULT_SUBJECT = 'Matematik';
const NEW_LESSON = 'new';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const main = $('ana-icerik');
const subjectSelect = $('subject-select');
const lessonSelect = $('lesson-select');
const boardText = $('board-text');
const imageInput = $('board-image-input');
const uploadZone = $('upload-zone');
const uploadPreview = $('upload-preview');
const extractBtn = $('extract-btn');
const clearImageBtn = $('clear-image-btn');
const demoBtn = $('load-demo-btn');
const generateBtn = $('generate-btn');
const publishBtn = $('publish-btn');
const sharePanel = $('share-panel');
const shareGrid = $('share-grid');
const busyBanner = $('busy-banner');
const busyText = $('busy-text');
const reviewWarning = $('review-warning');
const sampleWarning = $('sample-warning');
const levelsError = $('levels-error');
const toast = $('toast');

const fields = Object.fromEntries(
  LEVELS.map(level => [level, $(`level-${level}`)])
);

let lessons = [];
let lesson = null;
let source = 'text';
let published = false;
let busy = false;
let busyAction = '';
let selectedFile = null;
let previewUrl = null;
let toastTimer = null;
let needsReview = false;
let levelsTouched = false;
let pendingFocus = null;

function show(element, visible) {
  element.classList.toggle('hidden', !visible);
  element.hidden = !visible;
}

function setMessage(id, message = '') {
  const element = $(id);
  element.textContent = message;
  show(element, Boolean(message));
}

function clearMessages() {
  setMessage('status-alert');
  setMessage('error-alert');
}

function showToast(message) {
  window.clearTimeout(toastTimer);

  toast.textContent = message;
  toast.classList.add('is-visible');

  toastTimer = window.setTimeout(() => {
    toast.classList.remove('is-visible');
    toast.textContent = '';
  }, 3000);
}

function requestFocus(element) {
  if (busy) {
    pendingFocus = element;
    return;
  }

  element.focus();
}

function focusBoard() {
  show(boardText, true);
  requestFocus(boardText);
}

function showError(error) {
  const code = error?.code;

  if (Object.hasOwn(BOARD_ERRORS, code)) {
    setMessage('error-alert', BOARD_ERRORS[code]);
    boardText.setAttribute('aria-invalid', 'true');
    focusBoard();
    return;
  }

  if (code === 'incomplete_levels') {
    levelsTouched = true;
    show(levelsError, true);

    const missing = LEVELS.find(level => !fields[level].value.trim());

    if (missing) {
      requestFocus(fields[missing]);
    }

    setMessage('error-alert', ERROR_MESSAGES.incomplete_levels);
    return;
  }

  let message = 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';

  if (error instanceof ApiError && error.message && error.message !== code) {
    message = error.message;
  } else if (Object.hasOwn(ERROR_MESSAGES, code)) {
    message = ERROR_MESSAGES[code];
  }

  setMessage('error-alert', message);

  if (code === 'invalid_lesson' && !boardText.value.trim()) {
    boardText.setAttribute('aria-invalid', 'true');
    focusBoard();
  }
}

function readLevels() {
  return Object.fromEntries(
    LEVELS.map(level => [level, fields[level].value.trim()])
  );
}

function writeLevels(levels = {}) {
  for (const level of LEVELS) {
    fields[level].value = levels?.[level] ?? '';
    fields[level].removeAttribute('aria-invalid');
  }
}

function hasAllLevels() {
  return LEVELS.every(level => Boolean(fields[level].value.trim()));
}

function updateStepper() {
  const hasText = Boolean(boardText.value.trim());
  const hasLevels = LEVELS.some(level => Boolean(fields[level].value.trim()));
  const complete = hasAllLevels();

  const current = !hasText || !hasLevels ? 1 : complete ? 3 : 2;

  for (let index = 1; index <= 3; index += 1) {
    const step = $(`step-${index}`);
    const active = index === current && !published;

    step.classList.toggle('is-active', active);
    step.classList.toggle('is-done', published || index < current);

    if (active) {
      step.setAttribute('aria-current', 'step');
    } else {
      step.removeAttribute('aria-current');
    }
  }
}

function updateControls() {
  for (const control of main.querySelectorAll('button, input, select, textarea')) {
    control.disabled = busy;
  }

  boardText.readOnly = busy;

  for (const level of LEVELS) {
    fields[level].readOnly = busy;
  }

  extractBtn.disabled = busy || !selectedFile;
  clearImageBtn.disabled = busy || !selectedFile;

  publishBtn.disabled =
    busy ||
    published ||
    !boardText.value.trim() ||
    !hasAllLevels();

  uploadZone.setAttribute('aria-disabled', String(busy));
  main.setAttribute('aria-busy', String(busy));

  const message = BUSY_MESSAGES[busyAction] ?? '';

  if (message) {
    busyText.textContent = message;
  }

  show(busyBanner, busy && Boolean(message));

  if (busy) {
    uploadZone.classList.remove('is-dragover');
  }
}

function refresh() {
  $('source-badge').textContent = Object.hasOwn(SOURCES, source)
    ? SOURCES[source]
    : SOURCES.text;

  sampleWarning.textContent = SAMPLE_WARNING;
  show(sampleWarning, source === 'sample');

  reviewWarning.textContent = REVIEW_WARNING;
  show(reviewWarning, needsReview);

  let readyCount = 0;

  for (const level of LEVELS) {
    const field = fields[level];
    const ready = Boolean(field.value.trim());
    const badge = $(`state-${level}`);

    if (ready) {
      readyCount += 1;
    }

    $(`count-${level}`).textContent = `${field.value.length} karakter`;
    badge.textContent = ready ? 'Hazır' : 'Eksik';
    badge.className = `badge ${ready ? 'badge-success' : 'badge-warning'}`;

    if (!ready && levelsTouched) {
      field.setAttribute('aria-invalid', 'true');
    } else {
      field.removeAttribute('aria-invalid');
    }
  }

  show(
    levelsError,
    readyCount < LEVELS.length && (levelsTouched || readyCount > 0)
  );

  const statusBadge = $('lesson-status-badge');

  statusBadge.textContent = published ? 'Yayımlandı' : 'Taslak';
  statusBadge.className = `badge ${published ? 'badge-success' : 'badge-draft'}`;

  show(sharePanel, published && Boolean(lesson?.id));

  updateStepper();
  updateControls();
}

async function runAction(action, actionName = '') {
  if (busy) {
    return;
  }

  busy = true;
  busyAction = actionName;
  pendingFocus = null;

  clearMessages();
  updateControls();

  try {
    await action();
  } catch (error) {
    showError(error);
  } finally {
    busy = false;
    busyAction = '';

    refresh();

    const target = pendingFocus;
    pendingFocus = null;

    if (target) {
      target.focus();
    }
  }
}

function lessonUrl(page, lessonId, level) {
  const url = new URL(page, window.location.href);

  if (lessonId) {
    url.searchParams.set('lesson', lessonId);
  }

  if (LEVELS.includes(level)) {
    url.searchParams.set('level', level);
  }

  return url.href;
}

function updateNavigation(lessonId) {
  const studentUrl = lessonUrl('./ogrenci.html', lessonId);
  const summaryUrl = lessonUrl('./sinif-ozeti.html', lessonId);

  $('student-link').href = studentUrl;
  $('summary-link').href = summaryUrl;
  $('summary-cta').href = summaryUrl;
}

function renderShareCards(lessonId) {
  updateNavigation(lessonId);

  for (const level of SHARE_LEVELS) {
    const url = lessonUrl('./ogrenci.html', lessonId, level);
    const shareLink = $(`share-${level}`);
    const openLink = $(`open-${level}`);

    shareLink.href = url;
    shareLink.textContent = url;

    openLink.href = url;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
  }
}

function markDraft() {
  published = false;

  clearMessages();
  updateNavigation(lesson?.id);
  refresh();
}

function createOption(value, label) {
  const option = document.createElement('option');

  option.value = value;
  option.textContent = label;

  return option;
}

function renderSubjects(selectedSubject = DEFAULT_SUBJECT) {
  const subjects = new Set([DEFAULT_SUBJECT]);

  for (const item of lessons) {
    if (typeof item.subject === 'string' && item.subject.trim()) {
      subjects.add(item.subject.trim());
    }
  }

  if (selectedSubject) {
    subjects.add(selectedSubject);
  }

  const fragment = document.createDocumentFragment();

  for (const subject of subjects) {
    fragment.append(createOption(subject, subject));
  }

  subjectSelect.replaceChildren(fragment);
  subjectSelect.value = selectedSubject || DEFAULT_SUBJECT;
}

function renderLessons(selectedId = NEW_LESSON) {
  const fragment = document.createDocumentFragment();
  const subject = subjectSelect.value || DEFAULT_SUBJECT;

  fragment.append(createOption(NEW_LESSON, 'Yeni konu oluştur'));

  for (const item of lessons) {
    if ((item.subject || DEFAULT_SUBJECT) !== subject) {
      continue;
    }

    const title =
      item.title?.trim() ||
      item.text?.trim().split(/\r?\n/)[0]?.slice(0, 80) ||
      'Başlıksız konu';

    fragment.append(createOption(item.id, title));
  }

  lessonSelect.replaceChildren(fragment);

  const exists = Array.from(lessonSelect.options).some(
    option => option.value === selectedId
  );

  lessonSelect.value = exists ? selectedId : NEW_LESSON;
}

async function refreshLessonList(
  selectedId = lesson?.id ?? NEW_LESSON,
  selectedSubject = subjectSelect.value || DEFAULT_SUBJECT
) {
  const result = await listLessons();

  lessons = Array.isArray(result.lessons) ? result.lessons : [];

  renderSubjects(selectedSubject);
  renderLessons(selectedId);
}

function revokePreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }
}

function clearImage() {
  revokePreview();

  selectedFile = null;
  imageInput.value = '';

  uploadPreview.removeAttribute('src');
  show(uploadPreview, false);

  uploadZone.classList.remove('is-dragover');

  updateControls();
}

function selectImage(file) {
  if (busy || !file) {
    return;
  }

  clearMessages();

  if (!/^image\/[a-z0-9.+-]+$/i.test(file.type || '')) {
    imageInput.value = '';
    setMessage('error-alert', 'Lütfen geçerli bir görsel dosyası seçin.');
    return;
  }

  if (!Number.isSafeInteger(file.size) || file.size <= 0) {
    imageInput.value = '';
    setMessage('error-alert', 'Seçilen görsel boş veya dosya boyutu geçersiz.');
    return;
  }

  if (file.size > MAX_IMAGE_BYTES) {
    imageInput.value = '';
    setMessage('error-alert', 'Görsel boyutu en fazla 10 MB olabilir.');
    return;
  }

  revokePreview();

  selectedFile = file;
  previewUrl = URL.createObjectURL(file);

  uploadPreview.src = previewUrl;
  uploadPreview.alt = `Tahta fotoğrafı ön izlemesi: ${file.name || 'Görsel'}`;

  show(uploadPreview, true);

  setMessage(
    'status-alert',
    'Fotoğraf hazır. Metni çıkarmak için Fotoğraftan Metin Çıkar düğmesine basın.'
  );

  updateControls();
}

function fillLesson(data) {
  clearImage();

  lesson = data.id ? data : null;
  published = false;
  needsReview = false;
  levelsTouched = false;

  source = data.source ?? 'text';

  boardText.value = data.text ?? '';
  boardText.removeAttribute('aria-invalid');

  writeLevels(data.levels);

  renderSubjects(data.subject || DEFAULT_SUBJECT);
  renderLessons(data.id ?? NEW_LESSON);

  updateNavigation(data.id);
  refresh();
}

function startNewLesson() {
  const subject = subjectSelect.value || DEFAULT_SUBJECT;

  clearImage();

  lesson = null;
  published = false;
  needsReview = false;
  levelsTouched = false;
  source = 'text';

  boardText.value = '';
  boardText.removeAttribute('aria-invalid');

  writeLevels();

  renderSubjects(subject);
  renderLessons(NEW_LESSON);

  updateNavigation();
  refresh();
  focusBoard();
}

async function selectLesson(lessonId) {
  if (lessonId === NEW_LESSON) {
    startNewLesson();
    return;
  }

  const previousId = lesson?.id ?? NEW_LESSON;
  const previousSubject = lesson?.subject ?? subjectSelect.value;

  try {
    const selected = await getActiveLesson(lessonId);

    if (!selected || selected.id !== lessonId) {
      throw new ApiError('not_found');
    }

    fillLesson(selected);

    setMessage(
      'status-alert',
      'Kayıtlı konu yüklendi. İçeriği inceleyebilir ve düzenleyebilirsiniz.'
    );
  } catch (error) {
    renderSubjects(previousSubject);
    renderLessons(previousId);
    throw error;
  }
}

async function extractImage() {
  if (!selectedFile) {
    setMessage('error-alert', 'Önce bir tahta fotoğrafı seçin.');
    requestFocus(imageInput);
    return;
  }

  const result = await extractBoardTextFromImage(selectedFile);

  boardText.value = typeof result.text === 'string' ? result.text : '';
  boardText.removeAttribute('aria-invalid');

  source = result.source ?? 'image';
  published = false;
  needsReview = result.needsReview === true;
  levelsTouched = false;

  writeLevels();
  updateNavigation(lesson?.id);

  if (needsReview) {
    reviewWarning.textContent = REVIEW_WARNING;
    show(reviewWarning, true);
    focusBoard();
    return;
  }

  if (!boardText.value.trim()) {
    needsReview = true;
    show(reviewWarning, true);
    focusBoard();
    return;
  }

  setMessage('status-alert', 'Tahta metni çıkarıldı. Metni kontrol edip düzenleyebilirsiniz.');
  focusBoard();
}

async function loadDemoPreset() {
  const preset = await listDemoLessonPreset();

  fillLesson({
    subject: preset.subject || DEFAULT_SUBJECT,
    text: preset.text,
    levels: preset.levels,
    source: preset.source ?? 'sample'
  });

  setMessage(
    'status-alert',
    'Hazır örnek yüklendi. Üç düzeyi inceleyebilir ve düzenleyebilirsiniz.'
  );

  focusBoard();
}

async function generateLevels() {
  const text = boardText.value.trim();

  if (!text) {
    boardText.setAttribute('aria-invalid', 'true');

    if (needsReview) {
      show(reviewWarning, true);
    } else {
      setMessage('error-alert', 'Önce tahta metnini girin.');
    }

    focusBoard();
    return;
  }

  published = false;
  show(sharePanel, false);

  boardText.removeAttribute('aria-invalid');

  const result = await generateLevelsFromText(text);

  writeLevels(result.levels);

  source = result.source ?? 'text';
  needsReview = false;
  levelsTouched = true;

  updateNavigation(lesson?.id);

  if (!hasAllLevels()) {
    show(levelsError, true);

    const missing = LEVELS.find(level => !fields[level].value.trim());

    if (missing) {
      requestFocus(fields[missing]);
    }

    return;
  }

  setMessage(
    'status-alert',
    'Üç düzey oluşturuldu. Yayımlamadan önce anlatımları kontrol edin.'
  );

  requestFocus(fields.basic);
}

async function publish() {
  const text = boardText.value.trim();
  const levels = readLevels();
  const subject = subjectSelect.value || DEFAULT_SUBJECT;

  published = false;
  show(sharePanel, false);

  if (!text) {
    boardText.setAttribute('aria-invalid', 'true');
    setMessage('error-alert', 'Önce tahta metnini girin.');
    focusBoard();
    return;
  }

  levelsTouched = true;

  if (!hasAllLevels()) {
    throw new ApiError('incomplete_levels');
  }

  const payload = {
    subject,
    text,
    levels,
    source
  };

  if (lesson?.id) {
    lesson = await updateLessonLevels({
      lessonId: lesson.id,
      ...payload
    });
  } else {
    lesson = await createLesson(payload);
  }

  const localEntry = {
    ...lesson,
    title: text.split(/\r?\n/)[0].slice(0, 80)
  };

  const existingIndex = lessons.findIndex(item => item.id === lesson.id);

  if (existingIndex === -1) {
    lessons.unshift(localEntry);
  } else {
    lessons[existingIndex] = localEntry;
  }

  renderSubjects(subject);
  renderLessons(lesson.id);
  updateNavigation(lesson.id);

  const result = await publishLesson({ lessonId: lesson.id });

  if (result?.status !== 'published' || result.id !== lesson.id) {
    throw new ApiError('publish_failed', 'Ders yayımlanamadı. Lütfen tekrar deneyin.');
  }

  lesson = {
    ...lesson,
    status: result.status,
    publishedAt: result.publishedAt
  };

  published = true;

  renderShareCards(lesson.id);
  show(sharePanel, true);

  setMessage('status-alert', 'Ders başarıyla yayımlandı.');
  showToast('Ders yayımlandı.');

  try {
    await refreshLessonList(lesson.id, subject);
  } catch (error) {
    console.warn('Konu listesi yenilenemedi.', error);

    setMessage(
      'status-alert',
      'Ders yayımlandı. Konu listesi yenilenemedi.'
    );
  }

  requestFocus($('share-general'));
}

function fallbackCopy(text) {
  const temporary = document.createElement('textarea');
  const previousFocus = document.activeElement;

  temporary.value = text;
  temporary.readOnly = true;
  temporary.className = 'sr-only';
  temporary.setAttribute('aria-label', 'Kopyalanacak bağlantı');

  document.body.append(temporary);

  try {
    temporary.focus();
    temporary.select();
    temporary.setSelectionRange(0, text.length);

    return typeof document.execCommand === 'function'
      && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    temporary.remove();

    if (previousFocus instanceof HTMLElement) {
      previousFocus.focus();
    }
  }
}

async function copyLink(level) {
  if (busy || !published || !SHARE_LEVELS.includes(level)) {
    return;
  }

  const link = $(`share-${level}`);
  const text = link.href;

  let copied = false;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }

  if (!copied) {
    copied = fallbackCopy(text);
  }

  if (copied) {
    showToast('Bağlantı kopyalandı.');
    return;
  }

  const selection = window.getSelection();

  if (selection) {
    const range = document.createRange();

    range.selectNodeContents(link);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  link.focus();

  showToast('Bağlantıyı seçip elle kopyalayabilirsiniz.');
}

subjectSelect.addEventListener('change', () => {
  if (busy) {
    return;
  }

  clearMessages();
  startNewLesson();
});

lessonSelect.addEventListener('change', () => {
  const lessonId = lessonSelect.value;

  runAction(() => selectLesson(lessonId));
});

imageInput.addEventListener('change', () => {
  const file = imageInput.files?.[0];

  if (file) {
    selectImage(file);
  }
});

for (const eventName of ['dragenter', 'dragover']) {
  uploadZone.addEventListener(eventName, event => {
    event.preventDefault();
    event.stopPropagation();

    if (busy) {
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'none';
      }

      return;
    }

    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }

    uploadZone.classList.add('is-dragover');
  });
}

for (const eventName of ['dragleave', 'dragend']) {
  uploadZone.addEventListener(eventName, event => {
    event.preventDefault();
    event.stopPropagation();

    if (
      event.relatedTarget instanceof Node &&
      uploadZone.contains(event.relatedTarget)
    ) {
      return;
    }

    uploadZone.classList.remove('is-dragover');
  });
}

uploadZone.addEventListener('drop', event => {
  event.preventDefault();
  event.stopPropagation();

  uploadZone.classList.remove('is-dragover');

  if (busy) {
    return;
  }

  const file = event.dataTransfer?.files?.[0];

  if (file) {
    imageInput.value = '';
    selectImage(file);
  }
});

uploadZone.addEventListener('click', event => {
  if (busy) {
    event.preventDefault();
  }
});

clearImageBtn.addEventListener('click', () => {
  if (busy) {
    return;
  }

  clearImage();
  clearMessages();

  setMessage('status-alert', 'Fotoğraf kaldırıldı.');
  imageInput.focus();
});

extractBtn.addEventListener('click', () => {
  runAction(extractImage, 'extract');
});

demoBtn.addEventListener('click', () => {
  runAction(loadDemoPreset);
});

generateBtn.addEventListener('click', () => {
  runAction(generateLevels, 'generate');
});

publishBtn.addEventListener('click', () => {
  runAction(publish, 'publish');
});

boardText.addEventListener('input', () => {
  if (busy) {
    return;
  }

  boardText.removeAttribute('aria-invalid');
  needsReview = false;

  if (source !== 'sample' || !LEVELS.some(level => fields[level].value.trim())) {
    source = 'text';
  }

  markDraft();
});

for (const level of LEVELS) {
  fields[level].addEventListener('input', () => {
    if (busy) {
      return;
    }

    levelsTouched = true;

    if (source === 'sample' && !LEVELS.some(key => fields[key].value.trim())) {
      source = 'text';
    }

    markDraft();
  });
}

shareGrid.addEventListener('click', event => {
  if (!(event.target instanceof Element)) {
    return;
  }

  const button = event.target.closest('button[data-copy]');

  if (button && shareGrid.contains(button)) {
    void copyLink(button.dataset.copy);
  }
});

window.addEventListener('pagehide', revokePreview);

window.addEventListener('pageshow', event => {
  if (event.persisted && selectedFile && !previewUrl) {
    previewUrl = URL.createObjectURL(selectedFile);
    uploadPreview.src = previewUrl;
    show(uploadPreview, true);
  }
});

async function registerServiceWorker() {
  if (
    !('serviceWorker' in navigator) ||
    !['http:', 'https:'].includes(window.location.protocol)
  ) {
    return;
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration(
      new URL('./', window.location.href).href
    );

    if (registration) {
      return;
    }

    const inlineRegistration = Array.from(
      document.querySelectorAll('script[type="module"]:not([src])')
    ).some(script =>
      /navigator\.serviceWorker\.register\s*\(\s*['"]\.\/sw\.js['"]/.test(
        script.textContent
      )
    );

    if (!inlineRegistration) {
      await navigator.serviceWorker.register('./sw.js');
    }
  } catch (error) {
    console.warn('Servis çalışanı kaydedilemedi.', error);
  }
}

async function initialize() {
  const requestedId = new URL(window.location.href).searchParams.get('lesson');

  await refreshLessonList();

  if (requestedId === NEW_LESSON) {
    startNewLesson();
    return;
  }

  const requestedExists = requestedId
    && lessons.some(item => item.id === requestedId);

  const activeLesson = await getActiveLesson(
    requestedExists ? requestedId : undefined
  );

  if (activeLesson?.id) {
    fillLesson(activeLesson);
  } else {
    startNewLesson();
  }

  if (requestedId && !requestedExists) {
    setMessage(
      'status-alert',
      'İstenen konu bulunamadı. Varsayılan konu açıldı.'
    );
  }
}

$('mode-badge').textContent = API_MODE === 'mock'
  ? 'Örnek Veri Modu'
  : 'Canlı Veri Modu';

refresh();

void runAction(initialize);

if (document.readyState === 'complete') {
  void registerServiceWorker();
} else {
  window.addEventListener('load', registerServiceWorker, { once: true });
}
