import {
  API_MODE,
  ApiError,
  extractBoardTextFromImage,
  seedSampleLesson,
  generateLevelsFromText,
  checkHealth,
  listLessons,
  getLesson,
  createLesson,
  updateLessonLevels,
  publishLesson,
  getApiBaseUrl,
  isNativeMobile,
  isOfflineShareSupported,
  startOfflineBroadcast,
  stopOfflineBroadcast
} from './api.js';

import { createSpeechController } from './speech.js';
import { createPractice, findExpression, findExpressions } from './fractions.js';
import { setupNearbyTeacher } from './nearby.js';
import { setupResultInbox } from './inbox.js';
import {
  LEVEL_PREFIX,
  PacketError,
  encodeLevelPacket
} from './packet.js';

const $ = id => document.getElementById(id);

const LEVELS = ['basic', 'standard', 'advanced'];
const SHARE_LEVELS = [...LEVELS, 'general'];

const LEVEL_LABELS = {
  basic: 'Temel',
  standard: 'Standart',
  advanced: 'İleri'
};

const SOURCES = {
  model: 'Yapay zekâ',
  teacher: 'Öğretmen düzenledi',
  text: 'Öğretmen metni',
  image: 'Tahta fotoğrafı',
  sample: 'Hazır örnek',
  template: 'Hazır kalıp'
};

const ERROR_MESSAGES = {
  wrong_result: 'Tahtadaki sonuç hatalı görünüyor. İşlemi ve sonucu kontrol edin.',
  no_fraction_sum: 'Metinde kesir toplama işlemi bulunamadı. Örneğin 1/2 + 1/4 yazın.',
  conflicting_sums: 'Birden fazla farklı işlem bulundu. Tahta metninde tek bir işlem bırakın.',
  invalid_levels: 'Düzey içerikleri geçersiz. Üç düzeyin anlatımını kontrol edin.',
  incomplete_levels: 'Dersi yayımlamak için üç düzeyin tamamını doldurun.',
  already_published: 'Bu ders zaten yayımlanmış. Değişikliklerinizi yeni bir ders olarak yayımlayabilirsiniz.',
  image_too_large: 'Görsel 5 MB sınırını aşıyor. Daha küçük bir görsel seçin.',
  unsupported_image_format: 'Bu görsel biçimi desteklenmiyor. PNG, JPEG veya WebP biçiminde bir görsel seçin.',
  unsupported_media_type: 'Bu görsel biçimi desteklenmiyor. PNG, JPEG veya WebP biçiminde bir görsel seçin.',
  method_not_allowed: 'Bu işlem bu yöntemle desteklenmiyor.',
  mime_mismatch: 'Dosyanın içeriği ile görsel biçimi uyuşmuyor. Geçerli bir görsel seçin.',
  empty_image: 'Görsel boş veya seçilmemiş. Lütfen bir tahta fotoğrafı seçin.',
  invalid_image: 'Görsel okunamadı. Daha net ve geçerli bir tahta fotoğrafı seçin.',
  payload_too_large: 'Gönderilen içerik çok büyük. Metni kısaltın veya daha küçük bir görsel seçin.',
  unauthorized: 'Öğretmen oturumunuz sona ermiş olabilir. Lütfen işlemi tekrar deneyin.',
  forbidden: 'Bu derse erişme veya bu işlemi yapma yetkiniz bulunmuyor.',
  network_error: 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.',
  server_not_configured: 'Sunucu adresi ayarlı değil. Yukarıdaki "Yerel Sınıf Sunucusu Ayarı" bölümünden bilgisayarınızın adresini girin.',
  invalid_server_url: 'Geçerli bir sunucu adresi girin (ör. http://192.168.43.1:3000).',
  invalid_lesson: 'Ders bilgileri geçersiz. Tahta metnini ve düzey içeriklerini kontrol edin.',
  not_found: 'Seçilen ders bulunamadı. Ders listesini yenileyip tekrar deneyin.',
  invalid_level: 'Geçerli bir düzey seçin.',
  not_published: 'Bu ders henüz yayımlanmadı.',
  invalid_session: 'Oturum geçersiz. Sayfayı yenileyip tekrar deneyin.',
  invalid_json: 'Gönderilen bilgiler okunamadı. Lütfen tekrar deneyin.',
  invalid_request: 'İstek geçersiz. Girdiğiniz bilgileri kontrol edin.',
  invalid_student: 'Öğrenci bilgilerini kontrol edin.',
  invalid_answers: 'Yanıtlar geçersiz. Lütfen yanıtları kontrol edin.',
  already_submitted: 'Bu çalışma daha önce teslim edilmiş.',
  attempt_not_found: 'Öğrenci çalışması bulunamadı.',
  lesson_not_found: 'Ders bulunamadı. Ders listesini yenileyin.',
  rate_limited: 'Çok fazla istek gönderildi. Biraz bekleyip tekrar deneyin.',
  too_many_requests: 'Çok fazla istek gönderildi. Biraz bekleyip tekrar deneyin.',
  timeout: 'İşlem zaman aşımına uğradı. Lütfen tekrar deneyin.',
  upstream_error: 'İçerik üretme hizmetine ulaşılamadı. Lütfen tekrar deneyin.',
  ai_unavailable: 'İçerik üretme hizmeti şu anda kullanılamıyor. Daha sonra tekrar deneyin.',
  ocr_failed: 'Tahta fotoğrafı okunamadı. Daha net bir fotoğraf seçin veya metni elle yazın.',
  generation_failed: 'Düzeyler oluşturulamadı. Tahta metnini kontrol edip tekrar deneyin.',
  storage_error: 'Ders kaydedilemedi. Lütfen tekrar deneyin.',
  internal_error: 'Sunucuda bir hata oluştu. Lütfen tekrar deneyin.',
  empty_board: 'Önce tahta metnini girin veya bir tahta fotoğrafı okutun.',
  copy_failed: 'Bağlantı kopyalanamadı. Bağlantıyı seçip elle kopyalayabilirsiniz.'
};

const BOARD_ERRORS = new Set([
  'wrong_result',
  'no_fraction_sum',
  'conflicting_sums',
  'invalid_lesson',
  'empty_board'
]);

const IMAGE_ERRORS = new Set([
  'image_too_large',
  'unsupported_image_format',
  'mime_mismatch',
  'empty_image',
  'invalid_image',
  'ocr_failed'
]);

const BUSY_MESSAGES = {
  initialize: 'Dersler yükleniyor…',
  select: 'Ders açılıyor…',
  sample: 'Hazır örnek yükleniyor…',
  extract: 'Tahta okunuyor… İşlem 1 ila 40 saniye sürebilir.',
  generate: 'Üç düzey oluşturuluyor… İşlem 1 ila 40 saniye sürebilir.',
  publish: 'Ders kaydediliyor ve yayımlanıyor…'
};

const NEW_LESSON = 'new';
const DEFAULT_SUBJECT = 'Matematik';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp'
]);

const main = $('ana-icerik');
const subjectSelect = $('subject-select');
const lessonSelect = $('lesson-select');
const boardText = $('board-text');
const imageInput = $('board-image-input');
const uploadZone = $('upload-zone');
const uploadPreview = $('upload-preview');
const extractButton = $('extract-btn');
const rotateImageButton = $('rotate-image-btn');
const clearImageButton = $('clear-image-btn');
const sampleButton = $('load-demo-btn');
const generateButton = $('generate-btn');
const generateLocalButton = $('generate-local-btn');
const publishButton = $('publish-btn');
const reviewWarning = $('review-warning');
const sampleWarning = $('sample-warning');
const levelsError = $('levels-error');
const sharePanel = $('share-panel');
const busyBanner = $('busy-banner');
const toast = $('toast');

const fields = Object.fromEntries(
  LEVELS.map(level => [level, $(`level-${level}`)])
);

const speechButtons = Object.fromEntries(
  LEVELS.map(level => [level, $(`speak-${level}-btn`)])
);

const copyButtons = Array.from(document.querySelectorAll('[data-copy]'));
const copyPacketButtons = Array.from(document.querySelectorAll('[data-copy-packet]'));
const packetPasscodeInput = $('packet-passcode-input');
const offlineBroadcastPanel = $('offline-broadcast-panel');
const broadcastOfflineButton = $('broadcast-offline-btn');
const broadcastStatusBadge = $('broadcast-status-badge');

let broadcasting = false;

let lessons = [];
let lesson = null;
let localLessonId = null;
let source = 'text';
let needsReview = false;
let levelsTouched = false;
let busy = false;
let imageProcessing = false;
let sourceImageFile = null;
let selectedImage = null;
let imageRotation = 0;
let pendingRotation = 0;
let imageTaskId = 0;
let previewUrl = '';
let toastTimer = null;
let speechState = {
  status: 'idle',
  activeLabel: '',
  message: ''
};

function show(element, visible) {
  element.classList.toggle('hidden', !visible);
}

function setMessage(id, message = '') {
  const element = $(id);
  element.textContent = message;
  show(element, Boolean(message));
}

function clearMessages() {
  setMessage('status-alert');
  setMessage('error-alert');
  setMessage('board-feedback');
  show($('operation-picker'), false);
  boardText.removeAttribute('aria-invalid');
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('is-visible');

  toastTimer = window.setTimeout(() => {
    toast.classList.remove('is-visible');
    toast.textContent = '';
  }, 3200);
}

function requestFocus(element) {
  if (!element) return;

  window.requestAnimationFrame(() => {
    if (!element.disabled) {
      element.focus();
    }
  });
}

function errorMessage(error) {
  const code = error?.code;

  return Object.hasOwn(ERROR_MESSAGES, code)
    ? ERROR_MESSAGES[code]
    : ERROR_MESSAGES.internal_error;
}

function showError(error) {
  const code = error?.code;

  setMessage('status-alert');
  setMessage('error-alert', errorMessage(error));

  if (BOARD_ERRORS.has(code)) {
    // Üstteki uyarı, metin kutusuna odaklanınca görünmez kalıyordu; mesajı kutunun yanında da göster.
    setMessage('board-feedback', errorMessage(error));
    boardText.setAttribute('aria-invalid', 'true');
    requestFocus(boardText);
    return;
  }

  if (code === 'invalid_levels' || code === 'incomplete_levels') {
    levelsTouched = true;
    refresh();

    const missing = LEVELS.find(level => !fields[level].value.trim());
    requestFocus(fields[missing ?? 'basic']);
    return;
  }

  if (IMAGE_ERRORS.has(code)) {
    requestFocus(imageInput);
    return;
  }

  const alert = $('error-alert');
  alert.setAttribute('tabindex', '-1');
  requestFocus(alert);
}

function readLevels() {
  return Object.fromEntries(
    LEVELS.map(level => [level, fields[level].value.trim()])
  );
}

function writeLevels(levels = {}) {
  for (const level of LEVELS) {
    fields[level].value = levels?.[level] ?? '';
  }
}

function hasAllLevels() {
  return LEVELS.every(level => Boolean(fields[level].value.trim()));
}

function hasChanges() {
  if (!lesson) return true;

  if (boardText.value.trim() !== String(lesson.text ?? '').trim()) {
    return true;
  }

  return LEVELS.some(level =>
    fields[level].value.trim() !== String(lesson.levels?.[level] ?? '').trim()
  );
}

function isPublished() {
  return Boolean(
    lesson?.id &&
    lesson.status === 'published' &&
    !hasChanges()
  );
}

function updateSpeechButtons() {
  for (const level of LEVELS) {
    const button = speechButtons[level];
    const label = LEVEL_LABELS[level];
    const active = (
      speechState.activeLabel === label &&
      ['speaking', 'paused'].includes(speechState.status)
    );

    const caption = active ? 'Durdur' : 'Dinle';
    const icon = button.querySelector('svg');

    if (icon) {
      button.replaceChildren(icon, document.createTextNode(` ${caption}`));
    } else {
      button.textContent = caption;
    }

    button.classList.toggle('is-speaking', active);
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute(
      'aria-label',
      active
        ? `${label} düzeyinin sesli okumasını durdur`
        : `${label} düzey anlatımını dinle`
    );

    button.disabled = (
      busy ||
      speechState.status === 'unsupported' ||
      !fields[level].value.trim()
    );

    if (speechState.status === 'unsupported') {
      button.title = speechState.message;
    } else {
      button.removeAttribute('title');
    }
  }
}

const speech = createSpeechController({
  onStateChange(state) {
    speechState = state;
    updateSpeechButtons();

    if (state.status === 'error') {
      showToast(state.message);
    }
  }
});

function stopSpeech() {
  if (['speaking', 'paused'].includes(speechState.status)) {
    speech.stop();
  }
}

function toggleSpeech(level) {
  if (busy) return;

  const label = LEVEL_LABELS[level];
  const text = fields[level].value.trim();

  if (
    speechState.activeLabel === label &&
    ['speaking', 'paused'].includes(speechState.status)
  ) {
    speech.stop();
    return;
  }

  if (!text) {
    showToast('Önce bu düzeyin anlatımını doldurun.');
    return;
  }

  speech.speak(text, { label });
}

function updateStepper() {
  const published = isPublished();
  const hasLevels = LEVELS.some(level => fields[level].value.trim());
  const current = published || hasAllLevels() ? 3 : hasLevels ? 2 : 1;

  for (let index = 1; index <= 3; index += 1) {
    const step = $(`step-${index}`);
    const active = index === current;

    step.classList.toggle('is-active', active);
    step.classList.toggle('is-done', published || index < current);

    if (active) {
      step.setAttribute('aria-current', 'step');
    } else {
      step.removeAttribute('aria-current');
    }
  }
}

function lessonUrl(page, lessonId, level) {
  const url = new URL(page, window.location.href);

  if (lessonId) {
    url.searchParams.set('lesson', lessonId);
  }

  if (level && level !== 'general') {
    url.searchParams.set('level', level);
  }

  return url.href;
}

function updateNavigation(lessonId) {
  $('student-link').href = lessonUrl('./ogrenci.html', lessonId);
  $('summary-link').href = lessonUrl('./sinif-ozeti.html', lessonId);
  $('summary-cta').href = lessonUrl('./sinif-ozeti.html', lessonId);
}

function shareableStudentUrl(lessonId, level) {
  const baseUrl = isNativeMobile() ? getApiBaseUrl() : '';

  if (baseUrl) {
    const url = new URL('./ogrenci.html', `${baseUrl}/`);

    if (lessonId) {
      url.searchParams.set('lesson', lessonId);
    }

    if (level && level !== 'general') {
      url.searchParams.set('level', level);
    }

    return url.href;
  }

  return lessonUrl('./ogrenci.html', lessonId, level);
}

function renderShareCards(lessonId) {
  const native = isNativeMobile();

  for (const level of SHARE_LEVELS) {
    const shareUrl = shareableStudentUrl(lessonId, level);
    const localUrl = lessonUrl('./ogrenci.html', lessonId, level);
    const link = $(`share-${level}`);
    const openLink = $(`open-${level}`);

    link.href = shareUrl;
    link.textContent = shareUrl;
    openLink.href = localUrl;

    if (native) {
      openLink.removeAttribute('target');
      openLink.removeAttribute('rel');
    }
  }
}

function updateControls() {
  const published = isPublished();
  const hasText = Boolean(boardText.value.trim());

  main.setAttribute('aria-busy', String(busy));
  subjectSelect.disabled = busy;
  lessonSelect.disabled = busy;
  boardText.disabled = busy;
  imageInput.disabled = busy || imageProcessing;
  extractButton.disabled = busy || imageProcessing || !selectedImage;
  rotateImageButton.disabled = busy || imageProcessing || !sourceImageFile || !selectedImage;
  clearImageButton.disabled = busy || (!sourceImageFile && !selectedImage && !imageProcessing);
  sampleButton.disabled = busy;
  generateButton.disabled = busy || !hasText;
  generateLocalButton.disabled = busy || !hasText;
  publishButton.disabled = busy || !hasText || !hasAllLevels() || published;

  uploadZone.setAttribute('aria-disabled', String(busy));

  if (busy) {
    uploadZone.classList.remove('is-dragover');
  }

  for (const level of LEVELS) {
    fields[level].disabled = busy;
  }

  for (const button of copyButtons) {
    button.disabled = busy || !published;
  }

  const allLevelsReady = hasAllLevels();

  for (const button of copyPacketButtons) {
    button.disabled = busy || !allLevelsReady;
  }

  if (packetPasscodeInput) {
    packetPasscodeInput.disabled = busy || !allLevelsReady;
  }

  if (broadcastOfflineButton) {
    const supported = isOfflineShareSupported();
    show(broadcastOfflineButton, supported);
    broadcastOfflineButton.disabled = busy || (!allLevelsReady && !broadcasting);
    broadcastOfflineButton.textContent = broadcasting
      ? 'Yayını Durdur'
      : 'Sınıfa Çevrimdışı Yayınla';
  }

  if (broadcastStatusBadge) {
    broadcastStatusBadge.textContent = broadcasting ? 'Yayın Açık' : 'Kapalı';
    broadcastStatusBadge.className = `badge ${broadcasting ? 'badge-success' : 'badge-neutral'}`;
  }

  updateSpeechButtons();
}

function refresh() {
  const published = isPublished();

  $('source-badge').textContent = Object.hasOwn(SOURCES, source)
    ? SOURCES[source]
    : SOURCES.text;

  show(sampleWarning, source === 'sample');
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

  const badge = $('lesson-status-badge');

  badge.textContent = published ? 'Yayımlandı' : 'Taslak';
  badge.className = `badge ${published ? 'badge-success' : 'badge-draft'}`;

  show(sharePanel, published);
  show(offlineBroadcastPanel, hasAllLevels() || broadcasting);

  if (published) {
    renderShareCards(lesson.id);
  }

  updateNavigation(published ? lesson.id : null);
  updateStepper();
  updateControls();
}

async function runAction(action, actionName = '') {
  if (busy) return;

  busy = true;
  stopSpeech();
  clearMessages();

  $('busy-text').textContent = BUSY_MESSAGES[actionName] ?? 'İşlem sürüyor…';
  show(busyBanner, true);
  updateControls();

  try {
    await action();
  } catch (error) {
    showError(error);
  } finally {
    busy = false;
    show(busyBanner, false);
    refresh();
  }
}

function createOption(value, label) {
  const option = document.createElement('option');
  option.value = String(value);
  option.textContent = label;
  return option;
}

function renderSubjects(selectedSubject = DEFAULT_SUBJECT) {
  const subjects = new Set([
    DEFAULT_SUBJECT,
    ...lessons.map(item => item.subject || DEFAULT_SUBJECT),
    selectedSubject
  ]);

  subjectSelect.replaceChildren(
    ...Array.from(subjects, subject => createOption(subject, subject))
  );

  subjectSelect.value = selectedSubject;
}

function renderLessons(selectedId = NEW_LESSON) {
  const subject = subjectSelect.value || DEFAULT_SUBJECT;
  const options = [createOption(NEW_LESSON, 'Yeni konu oluştur')];

  for (const item of lessons) {
    if ((item.subject || DEFAULT_SUBJECT) !== subject) continue;

    const title = item.title || String(item.text ?? '').split(/\r?\n/)[0] || 'İsimsiz ders';
    const status = item.status === 'published' ? 'Yayımlandı' : 'Taslak';

    options.push(createOption(item.id, `${title} — ${status}`));
  }

  lessonSelect.replaceChildren(...options);

  const selected = String(selectedId ?? NEW_LESSON);

  lessonSelect.value = options.some(option => option.value === selected)
    ? selected
    : NEW_LESSON;
}

function rememberLesson(data) {
  const index = lessons.findIndex(item => String(item.id) === String(data.id));

  if (index < 0) {
    lessons.unshift(data);
  } else {
    lessons[index] = { ...lessons[index], ...data };
  }
}

async function refreshLessonList() {
  try {
    const result = await listLessons();
    lessons = result.lessons;

    if (lesson?.id) {
      rememberLesson(lesson);
    }
  } catch (error) {
    setMessage(
      'error-alert',
      `Ders işlemi tamamlandı ancak ders listesi yenilenemedi. ${errorMessage(error)}`
    );
  }

  renderSubjects(lesson?.subject || DEFAULT_SUBJECT);
  renderLessons(lesson?.id ?? NEW_LESSON);
}

function revokePreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = '';
  }
}

function jpegFileName(name) {
  const base = String(name ?? 'tahta-gorseli')
    .replace(/\.[^.]+$/, '')
    .trim();

  return `${base || 'tahta-gorseli'}.jpg`;
}

function loadImageElement(file) {
  const url = URL.createObjectURL(file);

  return new Promise((resolve, reject) => {
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ApiError('invalid_image'));
    };

    img.src = url;
  });
}

function canvasToJpegBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (!blob) {
          reject(new ApiError('invalid_image'));
          return;
        }

        resolve(blob);
      },
      'image/jpeg',
      quality
    );
  });
}

async function prepareBoardImage(file, rotationDegrees = 0) {
  const img = await loadImageElement(file);
  const angle = ((rotationDegrees % 360) + 360) % 360;
  const swapAxes = angle === 90 || angle === 270;
  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;

  if (!naturalWidth || !naturalHeight) {
    throw new ApiError('invalid_image');
  }

  const attempts = [
    { maxSide: 2048, quality: 0.85 },
    { maxSide: 2048, quality: 0.72 },
    { maxSide: 1600, quality: 0.72 },
    { maxSide: 1600, quality: 0.58 },
    { maxSide: 1280, quality: 0.58 }
  ];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new ApiError('invalid_image');
  }

  const baseWidth = swapAxes ? naturalHeight : naturalWidth;
  const baseHeight = swapAxes ? naturalWidth : naturalHeight;

  for (const { maxSide, quality } of attempts) {
    const scale = Math.min(1, maxSide / Math.max(baseWidth, baseHeight));
    const targetWidth = Math.max(1, Math.round(baseWidth * scale));
    const targetHeight = Math.max(1, Math.round(baseHeight * scale));
    const drawWidth = Math.max(1, Math.round(naturalWidth * scale));
    const drawHeight = Math.max(1, Math.round(naturalHeight * scale));

    canvas.width = targetWidth;
    canvas.height = targetHeight;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    ctx.save();
    ctx.translate(targetWidth / 2, targetHeight / 2);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.drawImage(img, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    ctx.restore();

    const blob = await canvasToJpegBlob(canvas, quality);

    if (blob.type !== 'image/jpeg') {
      throw new ApiError('unsupported_image_format');
    }

    if (blob.size <= MAX_IMAGE_BYTES) {
      return new File([blob], jpegFileName(file.name), {
        type: 'image/jpeg'
      });
    }
  }

  throw new ApiError('image_too_large');
}

function clearImage() {
  imageTaskId += 1;
  imageProcessing = false;
  revokePreview();
  sourceImageFile = null;
  selectedImage = null;
  imageRotation = 0;
  pendingRotation = 0;
  imageInput.value = '';
  uploadPreview.removeAttribute('src');
  show(uploadPreview, false);
  uploadZone.classList.remove('is-dragover');
  updateControls();
}

function showPreviewFile(file, altLabel) {
  revokePreview();
  selectedImage = file;
  previewUrl = URL.createObjectURL(file);
  uploadPreview.src = previewUrl;
  uploadPreview.alt = altLabel;
  show(uploadPreview, true);
}

function isSupportedImageFile(file) {
  const type = String(file?.type ?? '').toLowerCase();

  if (ALLOWED_IMAGE_TYPES.has(type)) {
    return true;
  }

  if (!type) {
    return /\.(png|jpe?g|webp)$/i.test(String(file?.name ?? ''));
  }

  return false;
}

async function selectImage(file) {
  if (busy || !file) return;

  clearMessages();
  const taskId = ++imageTaskId;

  try {
    if (!file.size) {
      throw new ApiError('empty_image');
    }

    if (!isSupportedImageFile(file)) {
      throw new ApiError('unsupported_image_format');
    }

    if (file.size > MAX_RAW_IMAGE_BYTES) {
      throw new ApiError('image_too_large');
    }

    imageProcessing = true;
    updateControls();
    setMessage('status-alert', 'Fotoğraf hazırlanıyor…');
    const prepared = await prepareBoardImage(file, 0);

    if (taskId !== imageTaskId) return;

    sourceImageFile = file;
    imageRotation = 0;
    pendingRotation = 0;
    showPreviewFile(prepared, `Tahta fotoğrafı ön izlemesi: ${file.name}`);

    const sizeMb = (prepared.size / (1024 * 1024)).toFixed(2);
    setMessage(
      'status-alert',
      `Fotoğraf hazır (${sizeMb} MB JPEG, konum bilgisi temizlendi). Metni aktarmak için Fotoğraftan Metin Çıkar düğmesine basın.`
    );
  } catch (error) {
    if (taskId !== imageTaskId) return;
    clearImage();
    showError(error);
  } finally {
    if (taskId === imageTaskId) {
      imageProcessing = false;
      updateControls();
    }
  }
}

async function rotateImage() {
  if (busy || imageProcessing || !sourceImageFile) return;

  clearMessages();
  const taskId = ++imageTaskId;
  pendingRotation = (pendingRotation + 90) % 360;
  const targetRotation = pendingRotation;
  imageProcessing = true;
  updateControls();

  try {
    const prepared = await prepareBoardImage(sourceImageFile, targetRotation);

    if (taskId !== imageTaskId) return;

    imageRotation = targetRotation;
    showPreviewFile(
      prepared,
      `Tahta fotoğrafı ön izlemesi (${imageRotation}° döndürülmüş): ${sourceImageFile.name}`
    );

    setMessage(
      'status-alert',
      imageRotation === 0
        ? 'Fotoğraf ilk yönüne döndürüldü.'
        : `Fotoğraf ${imageRotation}° döndürüldü.`
    );
  } catch (error) {
    if (taskId !== imageTaskId) return;
    pendingRotation = imageRotation;
    showError(error);
  } finally {
    if (taskId === imageTaskId) {
      imageProcessing = false;
      updateControls();
    }
  }
}

function fillLesson(data, { keepImage = false } = {}) {
  stopSpeech();

  if (!keepImage) {
    clearImage();
  }

  lesson = {
    ...data,
    levels: { ...data.levels }
  };

  boardText.value = data.text ?? '';
  writeLevels(data.levels);

  source = data.source ?? 'text';
  needsReview = Boolean(data.needsReview);
  levelsTouched = false;

  rememberLesson(lesson);
  renderSubjects(data.subject || DEFAULT_SUBJECT);
  renderLessons(data.id);
  refresh();
}

function startNewLesson() {
  stopSpeech();
  clearImage();
  clearMessages();

  lesson = null;
  localLessonId = null;
  source = 'text';
  needsReview = false;
  levelsTouched = false;

  boardText.value = '';
  writeLevels();
  renderLessons(NEW_LESSON);
  refresh();
}

async function selectLesson(lessonId) {
  if (!lessonId || lessonId === NEW_LESSON) {
    startNewLesson();
    requestFocus(boardText);
    return;
  }

  try {
    const data = await getLesson(lessonId);
    fillLesson(data);

    setMessage(
      'status-alert',
      data.status === 'published'
        ? 'Yayımlanmış ders açıldı. Öğrenci bağlantıları hazır.'
        : 'Taslak ders açıldı. İçerikleri düzenleyip yayımlayabilirsiniz.'
    );
  } catch (error) {
    renderSubjects(lesson?.subject || DEFAULT_SUBJECT);
    renderLessons(lesson?.id ?? NEW_LESSON);
    throw error;
  }
}

async function extractImage() {
  if (!selectedImage) {
    throw new ApiError('empty_image');
  }

  const result = await extractBoardTextFromImage(selectedImage);

  lesson = null;
  localLessonId = null;
  boardText.value = result.text ?? '';
  writeLevels();

  source = result.source ?? 'image';
  needsReview = Boolean(result.needsReview) || !boardText.value.trim();
  levelsTouched = false;

  renderLessons(NEW_LESSON);
  refresh();

  setMessage(
    'status-alert',
    needsReview
      ? 'Fotoğraf işlendi. Tahta metnini kontrol edin veya elle tamamlayın.'
      : 'Tahta metni aktarıldı. Metni kontrol edip üç düzey oluşturabilirsiniz.'
  );

  requestFocus(boardText);
}

async function loadSample() {
  const data = await seedSampleLesson();

  fillLesson(data);

  setMessage(
    'status-alert',
    'Hazır örnek yüklendi ve yayımlandı. Öğrenci bağlantıları hazır.'
  );

  await refreshLessonList();
}

const OFFLINE_FALLBACK_CODES = new Set([
  'network_error',
  'server_not_configured',
  'internal_error'
]);

function generateOnDevice({ serverUnreachable = false } = {}) {
  let prepared;
  try {
    prepared = createPractice(findExpression(boardText.value) ?? boardText.value);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    setMessage('error-alert', error.message);
    boardText.setAttribute('aria-invalid', 'true');
    requestFocus(boardText);
    return;
  }

  // Sunucudaki bir taslağı değiştirmeden yeni bir yerel çalışma başlat.
  lesson = null;
  localLessonId = null;
  renderLessons(NEW_LESSON);
  writeLevels(prepared.levels);
  source = 'template';
  needsReview = false;
  levelsTouched = true;
  setMessage(
    'status-alert',
    (serverUnreachable ? 'Sunucuya ulaşılamadı. ' : '') +
      'Üç düzey cihazda hazırlandı. Sunucuya kaydedilmedi. Anlatımları düzenleyip çevrimdışı paylaşabilirsiniz.'
  );
  requestFocus(fields.basic);
}

function showOperationPicker(operations) {
  $('operation-picker-title').textContent =
    `Tahtada ${operations.length} farklı işlem var. Hangisinden ders oluşturulsun? Seçilmeyenler metinden çıkarılır.`;

  $('operation-options').replaceChildren(...operations.map(operation => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary';
    button.textContent = operation;
    button.addEventListener('click', () => {
      boardText.value = operation;
      boardText.dispatchEvent(new Event('input', { bubbles: true }));
      show($('operation-picker'), false);
      void runAction(generateLevels, 'generate');
    });
    return button;
  }));

  show($('operation-picker'), true);
  requestFocus($('operation-options').firstElementChild);
}

async function generateLevels() {
  const text = boardText.value.trim();

  if (!text) {
    throw new ApiError('empty_board');
  }

  // Tahtada birden fazla işlem varsa hangisinden ders oluşturulacağını öğretmen seçer.
  const operations = findExpressions(text);
  if (operations.length > 1) {
    showOperationPicker(operations);
    return;
  }

  if (navigator.onLine === false) return generateOnDevice();

  // Wi-Fi bağlı görünüp sunucuya ulaşılamayabilir (hotspot, yanlış adres).
  // Sunucu 4 saniyede yanıt vermezse veya istek ağ hatasıyla biterse
  // beklemeden cihazdaki hazır kalıba geç.
  let data;
  try {
    await Promise.race([
      checkHealth(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new ApiError('network_error')), 4000)
      )
    ]);
    data = await generateLevelsFromText(text);
  } catch (error) {
    if (!OFFLINE_FALLBACK_CODES.has(error?.code)) throw error;
    return generateOnDevice({ serverUnreachable: true });
  }

  fillLesson(data, { keepImage: true });

  levelsTouched = true;
  needsReview = false;
  refresh();

  setMessage(
    'status-alert',
    hasAllLevels()
      ? source === 'template'
        ? 'Yapay zekâ anlatım üretemedi. Üç düzey, tahtadaki işleme göre hazır kalıpla yazıldı ve taslak kaydedildi. Kontrol edip yayımlayabilirsiniz.'
        : 'Üç düzey oluşturuldu ve taslak kaydedildi. Anlatımları kontrol edip dersi yayımlayabilirsiniz.'
      : 'Taslak kaydedildi. Yayımlamadan önce eksik düzeyleri tamamlayın.'
  );

  await refreshLessonList();

  const missing = LEVELS.find(level => !fields[level].value.trim());
  requestFocus(fields[missing ?? 'basic']);
}

async function publish() {
  const text = boardText.value.trim();
  const levels = readLevels();

  levelsTouched = true;

  if (!text) {
    throw new ApiError('empty_board');
  }

  if (!hasAllLevels()) {
    throw new ApiError('incomplete_levels');
  }

  if (isPublished()) {
    setMessage('status-alert', 'Bu ders zaten yayımlandı. Öğrenci bağlantıları hazır.');
    return;
  }

  const changed = hasChanges();
  let draft = lesson;

  if (!lesson?.id || lesson.status === 'published') {
    draft = await createLesson({ text, levels });
    fillLesson(draft, { keepImage: true });
  } else if (changed) {
    draft = await updateLessonLevels({
      lessonId: lesson.id,
      text,
      levels
    });

    fillLesson(draft, { keepImage: true });
  }

  if (!draft?.id) {
    throw new ApiError('invalid_lesson');
  }

  const result = await publishLesson({ lessonId: draft.id });

  fillLesson({
    ...draft,
    ...result,
    id: result.id ?? draft.id,
    text: result.text ?? draft.text ?? text,
    levels: result.levels ?? draft.levels ?? levels,
    status: result.status ?? 'published'
  }, { keepImage: true });

  setMessage(
    'status-alert',
    'Ders yayımlandı. Öğrenci bağlantılarını kopyalayıp paylaşabilirsiniz.'
  );

  showToast('Ders başarıyla yayımlandı.');

  await refreshLessonList();

  if (isPublished()) {
    sharePanel.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest'
    });
  }
}

function fallbackCopy(text) {
  const previousFocus = document.activeElement;
  const textarea = document.createElement('textarea');

  textarea.value = text;
  textarea.readOnly = true;
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  textarea.style.opacity = '0';

  document.body.append(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);

    return (
      typeof document.execCommand === 'function' &&
      document.execCommand('copy')
    );
  } catch {
    return false;
  } finally {
    textarea.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

async function copyText(text) {
  let copied = false;

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied) {
    copied = fallbackCopy(text);
  }

  return copied;
}

async function copyLink(level) {
  if (!isPublished() || !SHARE_LEVELS.includes(level)) return;

  const link = $(`share-${level}`);
  const copied = await copyText(link.href);

  if (copied) {
    const label = level === 'general' ? 'Genel ders' : LEVEL_LABELS[level];
    showToast(`${label} bağlantısı kopyalandı.`);
    return;
  }

  const selection = window.getSelection();

  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(link);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  setMessage('error-alert', ERROR_MESSAGES.copy_failed);
}

async function buildLevelPacketToken(level, passcode) {
  // Aynı dersin üç paketi ortak kimlik taşır. Yeni ders eski paketin üzerine yazılmaz.
  if (!lesson?.id && !localLessonId) {
    localLessonId = 'yerel-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
  }
  const lessonId = lesson?.id || localLessonId;
  const rawTitle = lesson?.title || boardText.value.trim().split(/\r?\n/)[0] || 'Çevrimdışı Ders';
  const title = String(rawTitle).trim().slice(0, 80) || 'Çevrimdışı Ders';

  return encodeLevelPacket(
    {
      lessonId,
      title,
      level,
      material: fields[level].value.trim()
    },
    passcode ? { passcode } : {}
  );
}

async function copyPacket(level) {
  if (!hasAllLevels() || !LEVELS.includes(level)) return;

  clearMessages();

  const passcode = String(packetPasscodeInput?.value ?? '').trim();

  if (passcode && (passcode.length < 4 || passcode.length > 32)) {
    setMessage('error-alert', 'Sınıf şifresi 4 ile 32 karakter arasında olmalıdır.');
    requestFocus(packetPasscodeInput);
    return;
  }

  try {
    const token = await buildLevelPacketToken(level, passcode);
    const copied = await copyText(token);
    const prefix = LEVEL_PREFIX[level];
    const tag = `${passcode ? 'TT1E' : 'TT1'}-${prefix}`;

    if (copied) {
      showToast(`${tag} paketi kopyalandı (${token.length} karakter).`);
      setMessage(
        'status-alert',
        `${tag} çevrimdışı paketi kopyalandı (${token.length} karakter). Öğrenciler bu kodu internetsiz olarak Öğrenci Ekranında açabilir.`
      );
      return;
    }

    setMessage('error-alert', `${ERROR_MESSAGES.copy_failed} Paket kodu: ${token}`);
  } catch (error) {
    if (error instanceof PacketError) {
      setMessage('error-alert', error.message);
      return;
    }

    setMessage('error-alert', ERROR_MESSAGES.internal_error);
  }
}

async function toggleOfflineBroadcast() {
  clearMessages();

  if (broadcasting) {
    try {
      await stopOfflineBroadcast();
    } finally {
      broadcasting = false;
      refresh();
      showToast('Çevrimdışı sınıf yayını durduruldu.');
      setMessage('status-alert', 'Çevrimdışı sınıf yayını durduruldu.');
    }
    return;
  }

  if (!hasAllLevels()) {
    setMessage('error-alert', 'Yayınlamak için üç düzeyin tamamını doldurun.');
    return;
  }

  const passcode = String(packetPasscodeInput?.value ?? '').trim();

  if (passcode && (passcode.length < 4 || passcode.length > 32)) {
    setMessage('error-alert', 'Sınıf şifresi 4 ile 32 karakter arasında olmalıdır.');
    requestFocus(packetPasscodeInput);
    return;
  }

  if (broadcastOfflineButton) {
    broadcastOfflineButton.disabled = true;
  }

  try {
    const packets = await Promise.all(
      LEVELS.map(level => buildLevelPacketToken(level, passcode))
    );
    const title = String(
      lesson?.title || boardText.value.trim().split(/\r?\n/)[0] || 'Çevrimdışı Ders'
    ).trim().slice(0, 80);

    await startOfflineBroadcast({ title, packets });
    broadcasting = true;
    showToast('3 düzey sınıf ağına yayınlandı. Öğrenciler "Sınıftaki Dersi Bul" ile çekebilir.');
    setMessage(
      'status-alert',
      passcode
        ? 'Şifreli TT1E paketleri (T/S/I) sınıf ağına yayınlanıyor. Öğrenciler kendi düzeylerini seçip şifreyle açabilir.'
        : '3 düzey (TT1-T, TT1-S, TT1-I) sınıf ağına yayınlanıyor. Öğrenciler aynı Wi-Fi ağına bağlanıp "Sınıftaki Dersi Bul ve Aç" düğmesine basabilir.'
    );
  } catch (error) {
    broadcasting = false;
    setMessage(
      'error-alert',
      error?.message || 'Çevrimdışı sınıf yayını başlatılamadı.'
    );
  } finally {
    refresh();
  }
}

subjectSelect.addEventListener('change', () => {
  if (busy) return;

  startNewLesson();
  requestFocus(boardText);
});

lessonSelect.addEventListener('change', () => {
  const lessonId = lessonSelect.value;
  void runAction(() => selectLesson(lessonId), 'select');
});

imageInput.addEventListener('change', () => {
  const file = imageInput.files?.[0];

  if (file) {
    void selectImage(file);
  }
});

for (const eventName of ['dragenter', 'dragover']) {
  uploadZone.addEventListener(eventName, event => {
    event.preventDefault();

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

uploadZone.addEventListener('dragleave', event => {
  if (!uploadZone.contains(event.relatedTarget)) {
    uploadZone.classList.remove('is-dragover');
  }
});

uploadZone.addEventListener('drop', event => {
  event.preventDefault();
  uploadZone.classList.remove('is-dragover');

  if (busy) return;

  const file = event.dataTransfer?.files?.[0];

  if (file) {
    imageInput.value = '';
    void selectImage(file);
  }
});

rotateImageButton.addEventListener('click', () => {
  void rotateImage();
});

clearImageButton.addEventListener('click', () => {
  if (busy) return;

  clearImage();
  clearMessages();

  setMessage('status-alert', 'Seçilen fotoğraf kaldırıldı.');
});

extractButton.addEventListener('click', () => {
  void runAction(extractImage, 'extract');
});

sampleButton.addEventListener('click', () => {
  void runAction(loadSample, 'sample');
});

generateLocalButton.addEventListener('click', () => {
  void runAction(generateOnDevice, 'generate');
});

generateButton.addEventListener('click', () => {
  void runAction(generateLevels, 'generate');
});

publishButton.addEventListener('click', () => {
  void runAction(publish, 'publish');
});

boardText.addEventListener('input', () => {
  stopSpeech();
  clearMessages();

  needsReview = false;

  if (source === 'sample' || !boardText.value.trim()) {
    source = 'text';
  }

  if (lesson && boardText.value.trim() === String(lesson.text ?? '').trim()) {
    source = lesson.source ?? 'text';
  }

  refresh();
});

for (const level of LEVELS) {
  fields[level].addEventListener('input', () => {
    stopSpeech();
    clearMessages();
    levelsTouched = true;
    if (source === 'model' || source === 'template') {
      source = 'teacher';
    }
    refresh();
  });

  speechButtons[level].addEventListener('click', () => {
    toggleSpeech(level);
  });
}

for (const button of copyButtons) {
  button.addEventListener('click', () => {
    void copyLink(button.dataset.copy);
  });
}

for (const button of copyPacketButtons) {
  button.addEventListener('click', () => {
    void copyPacket(button.dataset.copyPacket);
  });
}

window.addEventListener('pagehide', event => {
  stopSpeech();

  if (!event.persisted) {
    revokePreview();
    window.clearTimeout(toastTimer);
  }
});

async function registerServiceWorker() {
  if (
    !('serviceWorker' in navigator) ||
    !['http:', 'https:'].includes(window.location.protocol)
  ) {
    return;
  }

  if (isNativeMobile()) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map(reg => reg.unregister()));
    } catch {
      // Yerel mobil ortamda temizleme hatası uygulamayı etkilemez.
    }
    return;
  }

  try {
    await navigator.serviceWorker.register('./sw.js');
  } catch (error) {
    console.warn('Çevrimdışı kullanım desteği başlatılamadı.', error);
  }
}

function updateModeBadge() {
  if (navigator.onLine === false || (isNativeMobile() && !getApiBaseUrl())) {
    $('mode-badge').textContent = 'Çevrimdışı Hazır';
    return;
  }

  $('mode-badge').textContent = API_MODE === 'api'
    ? 'Canlı Bağlantı'
    : 'Çevrimdışı';
}

broadcastOfflineButton?.addEventListener('click', () => {
  void toggleOfflineBroadcast();
});

async function initialize() {
  updateModeBadge();
  renderSubjects();
  startNewLesson();

  if (navigator.onLine === false || (isNativeMobile() && !getApiBaseUrl())) {
    setMessage(
      'status-alert',
      'İnternetsiz çalışabilirsiniz. Kesir toplama işlemini yazın ve “Cihazda Oluştur”u seçin.'
    );
    return;
  }

  const { lessons: availableLessons } = await listLessons();

  lessons = availableLessons;
  renderSubjects();
  renderLessons();

  if (lessons.length === 0) {
    startNewLesson();
    return;
  }

  const requestedId = new URL(window.location.href).searchParams.get('lesson');

  const selected = lessons.find(item => String(item.id) === requestedId)
    ?? lessons[0];

  const data = await getLesson(selected.id);

  fillLesson(data);
  clearMessages();
}

void registerServiceWorker();
setupResultInbox();
setupNearbyTeacher(level => ({
  title: String(lesson?.title || boardText.value.trim().split(/\r?\n/)[0] || 'Ders notu').slice(0, 80),
  material: fields[level].value.trim()
}));
void runAction(initialize, 'initialize');
