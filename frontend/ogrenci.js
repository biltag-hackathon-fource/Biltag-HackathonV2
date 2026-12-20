import {
  ApiError,
  getPublicLesson,
  getStoredStudentProfile,
  clearStoredStudentProfile,
  openAttempt,
  submitAttempt,
  sendOfflineResult,
  getApiBaseUrl,
  isNativeMobile,
  discoverOfflinePackets
} from './api.js';

import {
  PacketError,
  inspectPacket,
  decodePacket,
  selectPacketForLevel,
  saveOfflinePacket,
  listOfflinePackets,
  removeOfflinePacket
} from './packet.js';

import { startPractice } from './practice.js';
import { nearbyAvailable, setupNearbyStudent } from './nearby.js';
import {
  addCards,
  flushResults,
  listCards,
  newClientId,
  pendingResultCount,
  queueResult,
  removeCard
} from './results.js';

import {
  createSpeechController,
  isSpeechSupported
} from './speech.js';

const LEVELS = Object.freeze({
  basic: 'Temel',
  standard: 'Standart',
  advanced: 'İleri'
});

const byId = id => document.getElementById(id);

const ui = {
  mode: byId('mode-badge'),
  nearby: byId('nearby-receive'),
  studentLink: byId('student-link'),
  navReport: byId('nav-report'),
  notifications: byId('notifications'),
  errors: byId('error-area'),
  loading: byId('loading'),
  retryArea: byId('retry-area'),
  retry: byId('retry-button'),
  missingLesson: byId('missing-lesson-section'),
  missingLessonTitle: byId('missing-lesson-title'),
  packetSection: byId('packet-section'),
  packetTitle: byId('packet-title'),
  pullOfflineBtn: byId('pull-offline-btn'),
  pullStatus: byId('pull-status'),
  pullLevelRadios: [...document.querySelectorAll('input[name="pullLevel"]')],
  manualPacketDetails: byId('manual-packet-details'),
  packetInput: byId('packet-input'),
  packetPasscode: byId('packet-passcode'),
  packetError: byId('packet-error'),
  decodePacketBtn: byId('decode-packet-btn'),
  offlineListEmpty: byId('offline-list-empty'),
  offlinePacketList: byId('offline-packet-list'),
  backToPacketsBtn: byId('back-to-packets-btn'),
  authSection: byId('auth-section'),
  authForm: byId('auth-form'),
  studentNo: byId('student-no-input'),
  studentNoHint: byId('student-no-hint'),
  studentName: byId('student-name-input'),
  studentNameHint: byId('student-name-hint'),
  authError: byId('auth-error'),
  authSubmit: byId('auth-submit'),
  lessonHeader: byId('lesson-header'),
  lessonTitle: byId('lesson-title'),
  levelBadge: byId('level-badge'),
  resetArea: byId('reset-area'),
  studentChip: byId('student-chip'),
  switchStudent: byId('switch-student-btn'),
  selection: byId('level-selection'),
  selectionTitle: byId('selection-title'),
  levelButtons: [...document.querySelectorAll('button[data-level]')],
  audioToolbar: byId('audio-toolbar'),
  speakAll: byId('speak-all-btn'),
  speakMaterial: byId('speak-material-btn'),
  speakQuestions: byId('speak-questions-btn'),
  speakPause: byId('speak-pause-btn'),
  speakStop: byId('speak-stop-btn'),
  speechRate: byId('speech-rate'),
  speechVoice: byId('speech-voice'),
  speechStatus: byId('speech-status'),
  speakResult: byId('speak-result-btn'),
  materialSection: byId('material-section'),
  materialTitle: byId('material-title'),
  material: byId('material-text'),
  fraction: byId('fraction-example'),
  quizSection: byId('quiz-section'),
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
  identity: byId('offline-identity'),
  identityNo: byId('offline-student-no'),
  identityName: byId('offline-student-name'),
  syncStatus: byId('sync-status'),
  cardsSection: byId('cards-section'),
  cardsList: byId('cards-list'),
  restart: byId('restart-button')
};

let lesson = null;
let student = null;
let attempt = null;
let offlinePacket = null;
let groups = [];
let busy = false;
let submitted = false;
let pendingLevel = null;

const defaultInstructions = ui.instructions.textContent.trim();
const defaultSubmitText = ui.submit.textContent.trim();
const defaultAuthText = ui.authSubmit.textContent.trim();
const speechAvailable = isSpeechSupported();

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
      return 'Bu ders henüz yayımlanmadı.';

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

    case 'network_error':
    case 'network':
      return 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.';

    case 'server_not_configured':
      return 'Sunucu adresi ayarlı değil. Aşağıdaki "Yerel Sınıf Sunucusu Ayarı" bölümünden adresi gir veya çevrimdışı TT1 paketi kullan.';

    default:
      return 'İşlem tamamlanamadı. Lütfen tekrar dene.';
  }
}

function showError(error, container = ui.errors) {
  container.replaceChildren();
  alertMessage(container, errorMessage(error), 'danger');
}

function updateSpeechState(state) {
  const paused = state.status === 'paused';
  const speaking = state.status === 'speaking';
  const unavailable = !speechAvailable || state.status === 'unsupported';

  ui.speechStatus.textContent = state.message;
  ui.speakPause.textContent = paused ? 'Devam Et' : 'Duraklat';
  ui.speakPause.setAttribute('aria-pressed', String(paused));

  ui.speakPause.disabled = unavailable || (!speaking && !paused);
  ui.speakStop.disabled = unavailable || (!speaking && !paused);

  ui.speakAll.disabled = unavailable || !attempt;
  ui.speakMaterial.disabled = unavailable || (!attempt && !offlinePacket?.material);
  ui.speakQuestions.disabled = unavailable || (!attempt && !offlinePacket?.questions);
  ui.speakResult.disabled = unavailable || !attempt?.result;

  ui.speechRate.disabled = unavailable;
  ui.speechVoice.disabled = unavailable;

  for (const group of groups) {
    group.audioButton.disabled = unavailable;
  }
}

const speech = createSpeechController({
  onStateChange: updateSpeechState
});

function populateVoices(voices) {
  const selectedVoice = speech.getState().voiceURI;
  const fragment = document.createDocumentFragment();

  const defaultOption = createElement(
    'option',
    '',
    'Varsayılan Türkçe ses'
  );

  defaultOption.value = '';
  fragment.append(defaultOption);

  for (const voice of voices) {
    const option = createElement(
      'option',
      '',
      `${voice.name} (${voice.lang})`
    );

    option.value = voice.voiceURI;
    fragment.append(option);
  }

  ui.speechVoice.replaceChildren(fragment);

  const available = voices.some(
    voice => voice.voiceURI === selectedVoice
  );

  ui.speechVoice.value = available ? selectedVoice : '';

  if (selectedVoice && !available) {
    speech.setVoice('');
  }
}

function selectedIndex(group) {
  const input = group.inputs.find(item => item.checked);
  return input ? Number(input.value) : undefined;
}

function selectedAnswers() {
  const entries = [];

  for (const group of groups) {
    const index = selectedIndex(group);

    if (index !== undefined) {
      entries.push([group.id, index]);
    }
  }

  return Object.fromEntries(entries);
}

function speakFullLesson() {
  if (!attempt || !lesson || !speechAvailable) {
    return;
  }

  speech.speakFullLesson({
    title: lesson.title,
    levelLabel: LEVELS[attempt.level],
    material: attempt.material,
    questions: attempt.questions,
    selectedMap: selectedAnswers()
  });
}

function speakMaterial() {
  if (!speechAvailable) {
    return;
  }

  if (offlinePacket) {
    speech.speakLessonMaterial(
      offlinePacket.title,
      LEVELS[offlinePacket.level] ?? '',
      offlinePacket.material
    );
    return;
  }

  if (!attempt || !lesson) {
    return;
  }

  speech.speakLessonMaterial(
    lesson.title,
    LEVELS[attempt.level],
    attempt.material
  );
}

function speakQuestions() {
  const questions = attempt?.questions ?? offlinePacket?.questions;
  if (!questions || !speechAvailable) {
    return;
  }

  speech.speakAllQuestions(
    questions,
    selectedAnswers()
  );
}

function speakResult() {
  if (!attempt?.result || !speechAvailable) {
    return;
  }

  speech.speakResult(attempt.result);
}

function initializeSpeech() {
  ui.speechStatus.setAttribute('aria-live', 'polite');
  ui.speechStatus.setAttribute('aria-atomic', 'true');
  ui.speakResult.textContent = 'Sonucu ve Desteği Dinle';

  ui.speakAll.addEventListener('click', speakFullLesson);
  ui.speakMaterial.addEventListener('click', speakMaterial);
  ui.speakQuestions.addEventListener('click', speakQuestions);
  ui.speakResult.addEventListener('click', speakResult);

  ui.speakPause.addEventListener('click', () => {
    speech.togglePause();
  });

  ui.speakStop.addEventListener('click', () => {
    speech.stop();
  });

  ui.speechRate.addEventListener('change', () => {
    speech.setRate(Number(ui.speechRate.value));
  });

  ui.speechVoice.addEventListener('change', () => {
    speech.setVoice(ui.speechVoice.value);
  });

  if (speechAvailable) {
    speech.setRate(Number(ui.speechRate.value) || 1);
    speech.subscribeVoices(populateVoices);
  }

  updateSpeechState(speech.getState());
}

function setBusy(value) {
  ui.nearby.disabled = value;
  busy = value;

  ui.authForm.setAttribute('aria-busy', String(value));
  ui.form.setAttribute('aria-busy', String(value));

  ui.studentNo.disabled = value;
  ui.studentName.disabled = value;
  ui.authSubmit.disabled = value;
  ui.switchStudent.disabled = value;
  ui.retry.disabled = value;
  ui.submit.disabled = value || submitted;

  for (const button of ui.levelButtons) {
    button.disabled = value;
  }

  for (const group of groups) {
    for (const input of group.inputs) {
      input.disabled = value || submitted;
    }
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

  const lessonId = requestedLesson &&
    !/[\u0000-\u001F\u007F]/u.test(requestedLesson)
    ? requestedLesson
    : null;

  return {
    lessonId,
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
    // Ders, tarayıcı geçmişi güncellenemediğinde de kullanılabilir.
  }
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
  speech.stop();
  ui.nearby.hidden = !nearbyAvailable;

  attempt = null;
  offlinePacket = null;
  groups = [];
  submitted = false;

  ui.questions.replaceChildren();
  ui.quizMessage.replaceChildren();

  ui.material.textContent = '';
  ui.materialSection.hidden = true;
  ui.audioToolbar.hidden = true;
  ui.fraction.hidden = true;
  ui.quizSection.hidden = true;
  ui.resultSection.hidden = true;

  ui.success.hidden = true;
  ui.review.hidden = true;
  ui.reviewText.textContent = '';
  ui.score.textContent = '';
  ui.identity.hidden = true;
  ui.syncStatus.hidden = true;
  ui.resultReport.hidden = false;

  ui.levelBadge.hidden = true;
  ui.levelBadge.textContent = '';
  ui.resetArea.hidden = true;
  ui.restart.hidden = true;
  ui.backToPacketsBtn.hidden = true;
  ui.switchStudent.hidden = false;
  ui.studentChip.hidden = false;

  ui.submit.textContent = defaultSubmitText;
  ui.submit.hidden = false;
  ui.submit.disabled = busy;
  ui.instructions.textContent = defaultInstructions;

  updateProgress(0, 0);
  updateSpeechState(speech.getState());
}

function showMissingLesson() {
  clearWork();

  lesson = null;
  student = null;
  pendingLevel = null;

  ui.mode.textContent = navigator.onLine === false || (isNativeMobile() && !getApiBaseUrl())
    ? 'Çevrimdışı Hazır' : 'Canlı Bağlantı';
  ui.notifications.replaceChildren();
  ui.errors.replaceChildren();
  ui.loading.hidden = true;
  ui.retryArea.hidden = true;
  ui.authSection.hidden = true;
  ui.lessonHeader.hidden = true;
  ui.selection.hidden = true;
  ui.missingLesson.hidden = false;
  ui.packetSection.hidden = false;
  renderOfflinePacketList();

  if (nearbyAvailable) {
    window.scrollTo(0, 0);
  } else {
    ui.missingLessonTitle.focus();
  }
}

function formatSavedDate(isoString) {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(new Date(isoString));
  } catch {
    return '';
  }
}

function renderOfflinePacketList() {
  const items = listOfflinePackets();
  ui.offlineListEmpty.hidden = items.length > 0;

  const nodes = items.map(item => {
    const li = createElement('li', 'offline-item');
    const info = createElement('div', 'offline-item-info');
    const meta = createElement('div', 'packet-meta');

    const levelLabel = item.level === 'questions' ? 'Sorular' : LEVELS[item.level] ?? item.prefix;
    const badgeClass = validLevel(item.level) ? `badge-${item.level}` : 'badge-neutral';
    const badgeText = item.encrypted
      ? `${levelLabel} (Kilitli · TT1E-${item.prefix})`
      : `${levelLabel} (TT1-${item.prefix})`;
    const badge = createElement('span', `badge ${badgeClass}`, badgeText);

    meta.append(badge);

    if (item.savedAt) {
      meta.append(createElement('span', '', formatSavedDate(item.savedAt)));
    }

    info.append(createElement('strong', '', item.title || item.lessonId), meta);

    const actions = createElement('div', 'offline-item-actions');

    const openBtn = createElement('button', 'btn btn-primary btn-sm', 'Aç');
    openBtn.type = 'button';
    openBtn.addEventListener('click', () => {
      if (item.encrypted && item.token && typeof item.material !== 'string') {
        if (ui.manualPacketDetails) {
          ui.manualPacketDetails.open = true;
        }
        ui.packetError.replaceChildren();
        ui.packetInput.value = item.token;
        ui.packetPasscode.value = '';
        alertMessage(
          ui.packetError,
          'Bu şifreli dersi açmak için sınıf şifresini girip "Paketi Çöz ve Dersi Aç" düğmesine bas.',
          'info'
        );
        ui.packetPasscode.focus();
        return;
      }

      openOfflinePacket(item);
    });

    const deleteBtn = createElement('button', 'btn btn-ghost btn-sm', 'Sil');
    deleteBtn.type = 'button';
    deleteBtn.setAttribute('aria-label', `${item.title || item.lessonId} çevrimdışı paketini sil`);
    deleteBtn.addEventListener('click', () => {
      removeOfflinePacket(item.id);
      renderOfflinePacketList();
      notify('Çevrimdışı ders cihazdan kaldırıldı.', 'info');
    });

    actions.append(openBtn, deleteBtn);
    li.append(info, actions);
    return li;
  });

  ui.offlinePacketList.replaceChildren(...nodes);
}

function openOfflinePacket(record) {
  const isQuiz = record.level === 'questions';

  clearWork();

  lesson = null;
  student = null;
  pendingLevel = null;
  offlinePacket = record;
  ui.nearby.hidden = true;

  ui.notifications.replaceChildren();
  ui.errors.replaceChildren();
  ui.packetError.replaceChildren();
  ui.loading.hidden = true;
  ui.retryArea.hidden = true;
  ui.missingLesson.hidden = true;
  ui.packetSection.hidden = true;
  ui.authSection.hidden = true;
  ui.selection.hidden = true;

  const levelLabel = isQuiz ? 'Sorular' : LEVELS[record.level] ?? record.prefix;
  const badgeClass = validLevel(record.level) ? `badge-${record.level}` : 'badge-neutral';

  ui.mode.textContent = 'Çevrimdışı Paket';
  ui.lessonTitle.textContent = isQuiz ? 'Soru paketi' : record.title || record.lessonId;
  ui.levelBadge.className = `badge ${badgeClass}`;
  ui.levelBadge.textContent = `${levelLabel} · TT1${record.encrypted ? 'E' : ''}-${record.prefix}`;
  ui.levelBadge.hidden = false;
  ui.studentChip.textContent = isQuiz ? 'Çevrimdışı çalışma' : 'Çevrimdışı okuma modu';
  ui.switchStudent.hidden = true;
  ui.backToPacketsBtn.hidden = false;

  ui.lessonHeader.hidden = false;
  ui.audioToolbar.hidden = false;
  if (isQuiz) {
    renderQuestions(record.questions);
    refreshChoices();
    ui.quizSection.hidden = false;
    if (isGradable(record)) {
      prepareIdentity();
      ui.instructions.textContent = 'Her soru için bir seçenek işaretle. İnternet olmasa da puanın bu cihazda hesaplanır; bağlantı gelince öğretmenine gönderilir.';
    } else {
      ui.submit.hidden = true;
      ui.instructions.textContent = 'Yanıtlarını bu ekranda işaretleyebilirsin. Bu paketin doğru cevapları yok; seçimlerin kaydedilmez ve gönderilmez.';
    }
  } else {
    ui.material.textContent = record.material;
    ui.fraction.hidden = !/1\s*\/\s*2\s*\+\s*1\s*\/\s*4/u.test(record.material);
    ui.materialSection.hidden = false;
  }

  updateSpeechState(speech.getState());
  ui.lessonTitle.focus();
}

function saveAndOpenPacket(packet, token) {
  if (packet.level === 'questions') packet.title = 'Soru paketi (' + packet.questions.length + ' soru)';
  saveOfflinePacket(packet, { token });
  renderOfflinePacketList();
  ui.packetInput.value = '';
  ui.packetPasscode.value = '';
  openOfflinePacket(packet);
  notify('Materyal açıldı ve bu cihaza kaydedildi.', 'success');
}

async function handleDecodePacket() {
  ui.packetError.replaceChildren();

  const token = String(ui.packetInput.value ?? '').trim();
  const passcode = String(ui.packetPasscode.value ?? '').trim();

  if (!token) {
    alertMessage(ui.packetError, 'Lütfen öğretmeninden aldığın TT1 paket kodunu yapıştır.', 'warning');
    ui.packetInput.focus();
    return;
  }

  ui.decodePacketBtn.disabled = true;

  try {
    const decoded = await decodePacket(token, passcode ? { passcode } : {});
    saveAndOpenPacket(decoded, token);
  } catch (error) {
    const message = error instanceof PacketError
      ? error.message
      : 'Paket kodu çözülemedi. Kodu eksiksiz kopyaladığından emin ol.';

    alertMessage(ui.packetError, message, 'danger');

    if (error instanceof PacketError && (error.code === 'passcode_required' || error.code === 'wrong_passcode')) {
      ui.packetPasscode.focus();
    } else {
      ui.packetInput.focus();
    }
  } finally {
    ui.decodePacketBtn.disabled = false;
  }
}

function showUnpublishedLesson() {
  clearWork();

  lesson = null;
  student = null;
  pendingLevel = null;

  ui.notifications.replaceChildren();
  ui.errors.replaceChildren();
  ui.loading.hidden = true;
  ui.retryArea.hidden = true;
  ui.missingLesson.hidden = true;
  ui.authSection.hidden = true;
  ui.lessonHeader.hidden = true;
  ui.selection.hidden = true;

  alertMessage(ui.errors, 'Bu ders henüz yayımlanmadı.', 'warning');
}

function showAuth({ focus = false, preserveFields = false } = {}) {
  clearWork();
  clearAuthErrors();

  student = null;

  ui.loading.hidden = true;
  ui.missingLesson.hidden = true;
  ui.packetSection.hidden = true;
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
  ui.lessonTitle.textContent = lesson.title;
  ui.studentChip.textContent = `No: ${student.studentNo} • ${student.name}`;
}

function showSelection(focus = false) {
  clearWork();
  showStudentHeader();

  ui.loading.hidden = true;
  ui.selection.hidden = false;

  updateLinks();

  if (focus) {
    ui.selectionTitle.focus();
  }
}

function showStudentError(error, focus = true) {
  if (student) {
    ui.studentNo.value = student.studentNo;
    ui.studentName.value = student.name;
  }

  clearStoredStudentProfile();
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

    const audioButton = createElement(
      'button',
      'btn btn-audio',
      'Soruyu Dinle'
    );

    audioButton.type = 'button';
    audioButton.disabled = !speechAvailable;
    audioButton.setAttribute(
      'aria-label',
      `${index + 1}. Soruyu Dinle`
    );

    const list = createElement('div', 'choice-list');
    const inputs = [];

    fieldset.append(legend, audioButton);

    question.choices.forEach((choice, choiceIndex) => {
      const label = createElement('label', 'choice-option');
      const input = document.createElement('input');
      const letter = String.fromCharCode(65 + choiceIndex);

      const text = createElement(
        'span',
        '',
        `${letter}) ${choice}`
      );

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

    const group = {
      id: question.id,
      fieldset,
      inputs,
      audioButton
    };

    audioButton.addEventListener('click', () => {
      if (!speechAvailable || (!attempt && !offlinePacket?.questions)) {
        return;
      }

      speech.speakQuestion(
        question,
        index,
        selectedIndex(group)
      );
    });

    fieldset.append(list);
    fragment.append(fieldset);

    return group;
  });

  ui.questions.replaceChildren(fragment);
  refreshChoices();
  updateSpeechState(speech.getState());
}

function displayResult(result, { restored = false, focus = true } = {}) {
  speech.stop();

  submitted = true;
  attempt.result = result;

  ui.quizMessage.replaceChildren();
  ui.score.textContent = `${result.score} / ${result.total}`;

  for (const group of groups) {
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

  if (!restored) cardFromSupport(feedback);

  ui.success.hidden = feedback != null;
  ui.review.hidden = feedback == null;
  ui.reviewText.textContent = feedback?.text ?? '';

  ui.restart.hidden = true;
  ui.resultSection.hidden = false;

  updateSpeechState(speech.getState());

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

    if (
      !opened ||
      !opened.attemptId ||
      !validLevel(opened.level) ||
      typeof opened.material !== 'string' ||
      !Array.isArray(opened.questions) ||
      opened.questions.length === 0 ||
      !opened.questions.every(question =>
        question &&
        question.id != null &&
        typeof question.text === 'string' &&
        Array.isArray(question.choices) &&
        question.choices.length > 0
      )
    ) {
      throw new ApiError('invalid_lesson');
    }

    clearWork();

    attempt = opened;
    pendingLevel = null;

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

    ui.material.textContent = attempt.material;
    ui.fraction.hidden = !/1\s*\/\s*2\s*\+\s*1\s*\/\s*4/u.test(
      attempt.material
    );

    renderQuestions(attempt.questions);
    ui.nearby.hidden = true;

    ui.audioToolbar.hidden = false;
    ui.materialSection.hidden = false;
    ui.quizSection.hidden = false;

    updateSpeechState(speech.getState());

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

  if (failure instanceof ApiError) {
    if (failure.code === 'not_found') {
      showMissingLesson();
      return;
    }

    if (failure.code === 'not_published') {
      showUnpublishedLesson();
      return;
    }

    if (
      ['invalid_student', 'student_mismatch', 'invalid_session']
        .includes(failure.code)
    ) {
      showStudentError(failure, focus);
      return;
    }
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

  if (validLevel(pendingLevel)) {
    await startAttempt(pendingLevel, true);
    return;
  }

  showSelection(true);
}

function collectAnswers() {
  const entries = [];
  let firstMissing = null;

  for (const group of groups) {
    const index = selectedIndex(group);

    if (index === undefined) {
      group.fieldset.setAttribute('aria-invalid', 'true');
      group.fieldset.setAttribute('aria-describedby', ui.quizMessage.id);

      firstMissing ??= group.inputs[0];
      continue;
    }

    group.fieldset.removeAttribute('aria-invalid');
    group.fieldset.removeAttribute('aria-describedby');

    entries.push([group.id, index]);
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

// Cevap anahtarı olan (şifreli) soru paketleri cihazda puanlanır.
function isGradable(record) {
  return record?.level === 'questions' &&
    Array.isArray(record.questions) &&
    record.questions.length > 0 &&
    record.questions.every(question => Number.isInteger(question.key));
}

const DEVICE_STUDENT_KEY = 'tek_tahta_cihaz_ogrenci_v1';
let shownOfflineResult = false;

function prepareIdentity() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(DEVICE_STUDENT_KEY) ?? 'null');
  } catch {
    saved = null;
  }
  saved ??= getStoredStudentProfile();
  ui.identityNo.value = saved?.studentNo ?? '';
  ui.identityName.value = saved?.name ?? '';
  ui.identity.disabled = false;
  ui.identity.hidden = false;
  shownOfflineResult = false;
}

function setSync(text) {
  if (!shownOfflineResult) return;
  ui.syncStatus.textContent = text;
  ui.syncStatus.hidden = false;
}

async function syncResults() {
  const waiting = pendingResultCount();
  if (!waiting) return;

  if (navigator.onLine === false) {
    setSync('Sonucun bu cihazda saklandı. İnternet gelince öğretmenine otomatik gönderilecek.');
    return;
  }

  setSync('Sonucun öğretmenine gönderiliyor…');
  const { pending } = await flushResults(sendOfflineResult);
  setSync(pending === 0
    ? 'Sonucun öğretmenine gönderildi.'
    : 'Sonucun bu cihazda saklandı. Öğretmenin sunucusuna ulaşınca otomatik gönderilecek.');
}

function renderCards() {
  const cards = listCards();
  ui.cardsSection.hidden = cards.length === 0;

  ui.cardsList.replaceChildren(...cards.map(card => {
    const item = createElement('li', 'knowledge-card');
    item.append(createElement('strong', '', card.question));

    if (card.chosen) item.append(createElement('span', 'card-wrong', 'Seçtiğin: ' + card.chosen));
    if (card.correct) item.append(createElement('span', 'card-right', 'Doğru cevap: ' + card.correct));
    if (card.note) item.append(createElement('span', '', card.note));
    if (card.missed > 1) item.append(createElement('span', 'muted', card.missed + ' kez yanlış yaptın.'));

    const done = createElement('button', 'btn btn-ghost btn-sm', 'Anladım, kartı kaldır');
    done.type = 'button';
    done.addEventListener('click', () => {
      removeCard(card.id);
      renderCards();
    });
    item.append(done);
    return item;
  }));
}

function gradeOffline() {
  const studentNo = ui.identityNo.value.trim();
  const name = normalizeName(ui.identityName.value);

  if (!validStudentNo(studentNo) || !validName(name)) {
    alertMessage(ui.quizMessage, 'Öğrenci numaran 1–12 rakamdan, adın 2–60 karakterden oluşmalı.', 'warning');
    (validStudentNo(studentNo) ? ui.identityName : ui.identityNo).focus();
    return;
  }

  const answers = collectAnswers();
  if (!answers) return;

  const wrong = [];
  let score = 0;

  for (const question of offlinePacket.questions) {
    const chosen = answers[question.id];
    if (chosen === question.key) {
      score += 1;
    } else {
      wrong.push({
        question: question.text,
        chosen: question.choices[chosen],
        correct: question.choices[question.key],
        note: question.note ?? ''
      });
    }
  }

  const result = {
    clientId: newClientId(),
    packetId: offlinePacket.lessonId,
    studentNo,
    name,
    score,
    total: offlinePacket.questions.length,
    wrong,
    completedAt: new Date().toISOString()
  };

  try {
    localStorage.setItem(DEVICE_STUDENT_KEY, JSON.stringify({ studentNo, name }));
  } catch {
    // Kaydedilemezse bir sonraki çözümde yeniden yazılır.
  }

  queueResult(result);
  addCards(wrong);
  showOfflineResult(result);
  void syncResults();
}

function showOfflineResult({ score, total, wrong }) {
  speech.stop();
  submitted = true;
  shownOfflineResult = true;

  ui.quizMessage.replaceChildren();
  ui.score.textContent = score + ' / ' + total;

  for (const group of groups) {
    for (const input of group.inputs) input.disabled = true;
  }

  ui.identity.disabled = true;
  ui.submit.disabled = true;
  ui.submit.textContent = 'Yanıtlar Değerlendirildi';
  ui.instructions.textContent = 'Sonucun hesaplandı. Bu çalışmadaki seçimlerin artık değiştirilemez.';
  updateProgress(total, total);

  ui.success.hidden = wrong.length > 0;
  ui.review.hidden = wrong.length === 0;
  ui.reviewText.textContent = wrong.length + ' soruyu yanlış yaptın. Bunlar için aşağıda Bilgi Kartı hazırladım.';

  ui.resultReport.hidden = true;
  ui.restart.hidden = true;
  ui.resultSection.hidden = false;

  renderCards();
  updateSpeechState(speech.getState());
  ui.resultTitle.focus();
}

// Çevrimiçi çalışmada sunucunun önerdiği tekrar adımı da kart olur.
function cardFromSupport(support) {
  const group = groups.find(item => item.id === support?.questionId);
  const question = group?.fieldset.querySelector('legend')?.textContent.replace(/^\d+\.\s*/u, '');
  if (!question || !support.text) return;

  addCards([{ question, chosen: '', correct: '', note: support.text }]);
  renderCards();
}

async function handleSubmit(event) {
  event.preventDefault();

  if (busy || submitted || groups.length === 0 || (!offlinePacket && (!student || !attempt))) {
    return;
  }

  ui.errors.replaceChildren();
  ui.quizMessage.replaceChildren();

  if (offlinePacket && isGradable(offlinePacket)) {
    gradeOffline();
    return;
  }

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

  if (failure instanceof ApiError) {
    if (
      ['invalid_student', 'student_mismatch', 'invalid_session']
        .includes(failure.code)
    ) {
      pendingLevel = attempt.level;
      showStudentError(failure, true);
      return;
    }

    if (failure.code === 'not_published') {
      showUnpublishedLesson();
      return;
    }
  }

  showError(failure, ui.quizMessage);
}

function switchStudent() {
  if (busy || !lesson) {
    return;
  }

  speech.stop();
  clearStoredStudentProfile();

  pendingLevel = null;

  ui.notifications.replaceChildren();
  ui.errors.replaceChildren();

  showAuth({ focus: true });

  notify(
    'Önceki teslimlerin korundu. Farklı bir öğrenciyle giriş yapabilirsin.',
    'success'
  );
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
  ui.missingLesson.hidden = true;
  ui.packetSection.hidden = true;
  ui.loading.hidden = false;
  ui.authSection.hidden = true;
  ui.selection.hidden = true;
  ui.lessonHeader.hidden = true;
  ui.studentChip.textContent = '';
  ui.lessonTitle.textContent = '';

  const parameters = readParameters();
  let initialLevel = null;

  try {
    if (!parameters.lessonId) {
      showMissingLesson();
      return;
    }

    const publicLesson = await getPublicLesson(parameters.lessonId);

    if (!publicLesson || !publicLesson.id) {
      showMissingLesson();
      return;
    }

    if (publicLesson.status !== 'published') {
      showUnpublishedLesson();
      return;
    }

    lesson = publicLesson;
    ui.lessonTitle.textContent = lesson.title;

    pendingLevel = parameters.level;
    updateLinks(pendingLevel);

    if (parameters.invalidLevel) {
      notify(
        'Bağlantıdaki düzey geçerli değil. Aşağıdan bir çalışma düzeyi seçebilirsin.',
        'warning'
      );
    }

    const stored = getStoredStudentProfile();

    if (!validProfile(stored)) {
      showAuth();
      return;
    }

    student = {
      studentNo: stored.studentNo,
      name: normalizeName(stored.name)
    };

    showStudentHeader();

    initialLevel = pendingLevel;

    if (!initialLevel) {
      showSelection();
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === 'not_found') {
      showMissingLesson();
      return;
    }

    if (error instanceof ApiError && error.code === 'not_published') {
      showUnpublishedLesson();
      return;
    }

    showError(error);

    ui.retryArea.hidden = false;
    ui.missingLesson.hidden = false;
    ui.packetSection.hidden = false;
    renderOfflinePacketList();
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

ui.mode.textContent = 'Canlı Bağlantı';
ui.mode.hidden = false;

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

ui.switchStudent.addEventListener('click', switchStudent);
ui.backToPacketsBtn.addEventListener('click', showMissingLesson);
ui.decodePacketBtn.addEventListener('click', () => {
  void handleDecodePacket();
});
function setPullStatus(message, isError = false) {
  if (!ui.pullStatus) return;

  if (!message) {
    ui.pullStatus.hidden = true;
    ui.pullStatus.textContent = '';
    return;
  }

  ui.pullStatus.textContent = message;
  ui.pullStatus.hidden = false;
  ui.pullStatus.className = isError ? 'alert alert-danger' : 'audio-status';
}

function getSelectedPullLevel() {
  const checked = ui.pullLevelRadios.find(radio => radio.checked);
  return checked && validLevel(checked.value) ? checked.value : 'standard';
}

function refreshPullLevelCards() {
  for (const radio of ui.pullLevelRadios) {
    radio.parentElement?.classList.toggle('is-selected', radio.checked);
  }
}

async function handlePullOfflinePacket() {
  if (!ui.pullOfflineBtn) return;

  ui.packetError.replaceChildren();
  const level = getSelectedPullLevel();
  const levelLabel = LEVELS[level];

  ui.pullOfflineBtn.disabled = true;
  setPullStatus(`Sınıf ağında ${levelLabel} düzey dersi aranıyor…`);

  try {
    const { packets } = await discoverOfflinePackets();
    const token = selectPacketForLevel(packets, level);
    const info = inspectPacket(token);
    const passcode = String(ui.packetPasscode.value ?? '').trim();

    if (info.encrypted && !passcode) {
      setPullStatus('Ders bulundu! Öğretmeninin verdiği sınıf şifresini girip açabilirsin.');
      if (ui.manualPacketDetails) {
        ui.manualPacketDetails.open = true;
      }
      ui.packetInput.value = token;
      alertMessage(
        ui.packetError,
        'Bu ders şifrelidir. Öğretmeninin verdiği sınıf şifresini yazıp "Paketi Çöz ve Dersi Aç" düğmesine bas.',
        'info'
      );
      ui.packetPasscode.focus();
      return;
    }

    const decoded = await decodePacket(token, passcode ? { passcode } : {});
    saveOfflinePacket(decoded, { token });
    renderOfflinePacketList();
    setPullStatus('');
    ui.packetPasscode.value = '';
    ui.packetInput.value = '';
    openOfflinePacket(decoded);
    notify(`${levelLabel} düzey dersi sınıf ağından alındı ve cihaza kaydedildi.`, 'success');
  } catch (error) {
    const message = error instanceof PacketError || error instanceof ApiError
      ? error.message
      : 'Sınıfta uygun düzey dersi bulunamadı.';
    setPullStatus(message, true);
  } finally {
    ui.pullOfflineBtn.disabled = false;
  }
}

ui.pullOfflineBtn?.addEventListener('click', () => {
  void handlePullOfflinePacket();
});

for (const radio of ui.pullLevelRadios) {
  radio.addEventListener('change', refreshPullLevelCards);
}
refreshPullLevelCards();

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

ui.retry.addEventListener('click', () => {
  void initialize();
});

if (
  'serviceWorker' in navigator &&
  ['http:', 'https:'].includes(window.location.protocol)
) {
  if (isNativeMobile()) {
    navigator.serviceWorker.getRegistrations()
      .then(registrations => Promise.all(registrations.map(reg => reg.unregister())))
      .catch(() => {});
  } else {
    const registerWorker = () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ders, çevrimdışı kullanım etkinleştirilemediğinde de açılabilir.
      });
    };

    if (document.readyState === 'complete') {
      registerWorker();
    } else {
      window.addEventListener('load', registerWorker, { once: true });
    }
  }
}

initializeSpeech();

if (new URLSearchParams(window.location.search).get('mod') === 'bireysel') {
  document.title = 'Kendim Çalış | Tek Tahta';
  byId('page-title').textContent = 'Kendim Çalış';
  byId('student-intro').textContent = 'Kesirleri kendi hızında öğren. Anlatım bu cihazda hazırlanır.';
  document.querySelector('.practice-link').hidden = true;
  ui.mode.textContent = 'İnternetsiz çalışma';
  ui.speakAll.hidden = true;
  ui.speakQuestions.hidden = true;
  ui.speakMaterial.setAttribute('aria-controls', 'practice-result');
  byId('audio-toolbar-description').textContent = 'Seçtiğin anlatımı Türkçe dinleyebilirsin.';

  startPractice(material => {
    if (offlinePacket) speech.stop();
    offlinePacket = material;
    ui.audioToolbar.hidden = !material;
    updateSpeechState(speech.getState());
  });
} else {
  setupNearbyStudent(saveAndOpenPacket);
  renderCards();
  void syncResults();
  window.addEventListener('online', () => void syncResults());
  setInterval(() => {
    if (pendingResultCount() > 0) void syncResults();
  }, 30000);
  void initialize();
}
