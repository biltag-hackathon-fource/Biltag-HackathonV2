import {
  API_MODE,
  listLessons,
  getActiveLesson,
  getSummary,
  getStudentDetails
} from './api.js';

const byId = id => document.getElementById(id);

const elements = {
  modeBadge: byId('mode-badge'),
  studentLink: byId('student-link'),
  summaryLink: byId('summary-link'),
  lessonTitle: byId('lesson-title'),
  subjectSelect: byId('subject-select'),
  lessonSelect: byId('lesson-select'),
  lessonWarning: byId('lesson-warning'),
  lessonWarningMessage: byId('lesson-warning-message'),
  refreshButton: byId('refresh-button'),
  demoControls: byId('demo-controls'),
  presetButtons: Array.from(
    document.querySelectorAll('#demo-controls button[data-preset]')
  ),
  summaryStatus: byId('summary-status'),
  errorAlert: byId('error-alert'),
  errorMessage: byId('error-message'),
  retryButton: byId('retry-button'),
  loadingAlert: byId('loading-alert'),
  summaryContent: byId('summary-content'),
  completedValue: byId('completed-value'),
  averageValue: byId('average-value'),
  focusValue: byId('focus-value'),
  banner: byId('recommendation-banner'),
  recommendationTitle: byId('recommendation-title'),
  recommendationDescription: byId('recommendation-description'),
  objectiveList: byId('objective-list'),
  toggleDetailsButton: byId('toggle-details-btn'),
  detailsPanel: byId('student-details-panel'),
  studentDetailList: byId('student-detail-list')
};

const LEVEL_LABELS = Object.freeze({
  basic: 'Temel',
  standard: 'Standart',
  advanced: 'İleri'
});

const PRESET_LABELS = Object.freeze({
  live: 'Canlı / Örnek',
  empty: 'Henüz teslim yok',
  'all-correct': 'Hepsi doğru',
  sample: 'Sabit 2 teslim örneği'
});

const numberFormatter = new Intl.NumberFormat('tr-TR');

let lessons = [];
let selectedLessonId = null;
let selectedPreset = 'live';
let detailsExpanded = false;
let summaryRequestId = 0;
let detailsRequestId = 0;
let catalogRequestId = 0;
let catalogLoading = false;
let summaryLoading = false;

function createElement(tagName, className = '', text = null) {
  const element = document.createElement(tagName);

  if (className) {
    element.className = className;
  }

  if (text !== null && text !== undefined) {
    element.textContent = String(text);
  }

  return element;
}

function createOption(value, label) {
  const option = createElement('option', '', label);
  option.value = value;
  return option;
}

function formatPercent(value) {
  return value === null || value === undefined
    ? '—'
    : `%${numberFormatter.format(Math.round(value))}`;
}

function calculateAverage(objectives) {
  let correct = 0;
  let total = 0;

  for (const objective of objectives) {
    correct += objective.correct;
    total += objective.total;
  }

  return total > 0 ? Math.round((correct * 100) / total) : null;
}

function getLessonSubject(lesson) {
  return lesson.subject?.trim() || 'Matematik';
}

function getLessonTitle(lesson) {
  return lesson.title?.trim() || lesson.text?.trim() || 'Başlıksız konu';
}

function getSelectedLesson() {
  return lessons.find(lesson => lesson.id === selectedLessonId);
}

function updateLessonLinks(lessonId) {
  const studentUrl = new URL('./ogrenci.html', window.location.href);
  const summaryUrl = new URL('./sinif-ozeti.html', window.location.href);

  studentUrl.searchParams.set('lesson', lessonId);
  summaryUrl.searchParams.set('lesson', lessonId);

  elements.studentLink.href = studentUrl.href;
  elements.summaryLink.href = summaryUrl.href;
}

function updateLessonUrl(lessonId) {
  const url = new URL(window.location.href);

  if (url.searchParams.get('lesson') === lessonId) {
    return;
  }

  url.searchParams.set('lesson', lessonId);

  try {
    window.history.replaceState(window.history.state, '', url.href);
  } catch {
    // Yerel dosya önizlemelerinde tarayıcı URL değişikliğini engelleyebilir.
  }
}

function renderLessonWarning(show) {
  elements.lessonWarningMessage.textContent =
    'İstenen konu bulunamadı. Varsayılan konu görüntüleniyor.';

  elements.lessonWarning.hidden = !show;
}

function renderSubjectOptions(selectedSubject) {
  const subjects = [
    ...new Set(lessons.map(getLessonSubject))
  ];

  const fragment = document.createDocumentFragment();

  for (const subject of subjects) {
    fragment.append(createOption(subject, subject));
  }

  elements.subjectSelect.replaceChildren(fragment);
  elements.subjectSelect.value = selectedSubject;
}

function renderLessonOptions(subject, lessonId) {
  const matchingLessons = lessons.filter(
    lesson => getLessonSubject(lesson) === subject
  );

  const fragment = document.createDocumentFragment();

  for (const lesson of matchingLessons) {
    fragment.append(createOption(lesson.id, getLessonTitle(lesson)));
  }

  if (matchingLessons.length === 0) {
    const option = createOption('', 'Henüz konu bulunmuyor');
    option.disabled = true;
    option.selected = true;
    fragment.append(option);
  }

  elements.lessonSelect.replaceChildren(fragment);

  if (matchingLessons.some(lesson => lesson.id === lessonId)) {
    elements.lessonSelect.value = lessonId;
  } else if (matchingLessons.length > 0) {
    elements.lessonSelect.value = matchingLessons[0].id;
  }

  elements.lessonSelect.disabled =
    catalogLoading || matchingLessons.length === 0;
}

function renderSelectedLesson(lesson) {
  const subject = getLessonSubject(lesson);
  const title = getLessonTitle(lesson);

  elements.subjectSelect.value = subject;
  renderLessonOptions(subject, lesson.id);

  elements.lessonTitle.textContent = `${subject} · ${title}`;

  updateLessonLinks(lesson.id);
  updateLessonUrl(lesson.id);
}

function updatePresetButtons() {
  for (const button of elements.presetButtons) {
    const active = button.dataset.preset === selectedPreset;

    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
    button.disabled = catalogLoading || !selectedLessonId;
  }
}

function updateLoadingState() {
  const loading = catalogLoading || summaryLoading;

  elements.loadingAlert.hidden = !loading;
  elements.summaryContent.setAttribute('aria-busy', String(loading));

  elements.refreshButton.disabled = loading;
  elements.retryButton.disabled = loading;

  elements.subjectSelect.disabled =
    catalogLoading || lessons.length === 0;

  elements.lessonSelect.disabled =
    catalogLoading || !selectedLessonId;

  elements.toggleDetailsButton.disabled =
    loading || !selectedLessonId;

  updatePresetButtons();
}

function hideError() {
  elements.errorAlert.hidden = true;
  elements.errorMessage.textContent = '';
}

function showError(error) {
  const message = error instanceof Error && error.message
    ? error.message
    : 'Sınıf özeti yüklenemedi. Lütfen tekrar deneyin.';

  elements.errorMessage.textContent = message;
  elements.errorAlert.hidden = false;
  elements.summaryContent.hidden = true;
  elements.summaryStatus.textContent = 'Sınıf özeti yüklenemedi.';
}

function renderMetrics(summary) {
  const average = calculateAverage(summary.objectives);

  elements.completedValue.textContent =
    numberFormatter.format(summary.completed);

  elements.averageValue.textContent = formatPercent(average);

  if (summary.completed === 0) {
    elements.focusValue.textContent = 'Bekleniyor';
  } else if (summary.recommendation) {
    elements.focusValue.textContent = 'Tekrar öneriliyor';
  } else {
    elements.focusValue.textContent = 'Tekrar gerekmiyor';
  }
}

function renderRecommendation(summary) {
  const {
    completed,
    recommendation,
    message
  } = summary;

  if (completed === 0) {
    elements.banner.className = 'alert alert-info';
    elements.recommendationTitle.textContent =
      message || 'Henüz teslim yok';

    elements.recommendationDescription.textContent =
      'Öğrenciler çalışmalarını teslim ettiğinde kazanım sonuçları ve tekrar önerisi burada görünecek.';

    return;
  }

  if (!recommendation) {
    elements.banner.className = 'alert alert-success';
    elements.recommendationTitle.textContent =
      message || 'Tekrar gerekmiyor';

    elements.recommendationDescription.textContent =
      'Teslim edilen çalışmalarda tüm sorular doğru yanıtlandı. Bir sonraki konuya geçebilirsiniz.';

    return;
  }

  elements.banner.className = 'alert alert-warning';
  elements.recommendationTitle.textContent =
    message || `Tekrar önerisi: ${recommendation.label}`;

  const objective = summary.objectives.find(
    entry => entry.id === recommendation.id
  );

  if (objective && objective.total > 0) {
    elements.recommendationDescription.textContent =
      `Bu kazanımda ${numberFormatter.format(objective.total)} yanıttan ` +
      `${numberFormatter.format(objective.correct)} tanesi doğru ` +
      `(${formatPercent(objective.percent)}). ` +
      'Bir sonraki derste bu kazanıma yönelik kısa bir tekrar yapabilirsiniz.';
  } else {
    elements.recommendationDescription.textContent =
      'Bir sonraki derste bu kazanıma yönelik kısa bir tekrar yapabilirsiniz.';
  }
}

function createProgressBar(objective, isRecommended) {
  const track = createElement('div', 'progress-track');
  const fill = createElement('div', 'progress-fill');

  const value = Number.isFinite(objective.percent)
    ? Math.max(0, Math.min(100, objective.percent))
    : 0;

  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', `${objective.label} başarı oranı`);
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', String(value));

  track.setAttribute(
    'aria-valuetext',
    objective.total === 0
      ? 'Henüz teslim yok.'
      : `${formatPercent(value)} başarı, ` +
        `${numberFormatter.format(objective.total)} yanıttan ` +
        `${numberFormatter.format(objective.correct)} doğru.`
  );

  fill.style.setProperty('--progress', `${value}%`);
  fill.style.width = `${value}%`;
  fill.setAttribute('aria-hidden', 'true');

  if (isRecommended) {
    fill.classList.add('is-warning');
  }

  track.append(fill);

  return track;
}

function createFlexibleGroup() {
  const group = createElement('div');

  group.style.display = 'flex';
  group.style.alignItems = 'center';
  group.style.flexWrap = 'wrap';
  group.style.gap = '0.5rem';

  return group;
}

function createObjectiveCard(objective, index, recommendation) {
  const { id, label, correct, total, percent } = objective;
  const isRecommended = recommendation?.id === id;

  const card = createElement('article', 'objective-card');
  const headingId = `objective-heading-${index + 1}`;

  card.setAttribute('role', 'listitem');
  card.setAttribute('aria-labelledby', headingId);

  const header = createElement('div', 'objective-head');
  const headingGroup = createFlexibleGroup();

  const orderBadge = createElement(
    'span',
    'badge badge-neutral',
    index + 1
  );

  orderBadge.setAttribute('aria-hidden', 'true');

  const heading = createElement('h3', '', label);
  heading.id = headingId;

  headingGroup.append(orderBadge, heading);

  if (isRecommended) {
    headingGroup.append(
      createElement('span', 'badge badge-warning', 'Tekrar önerisi')
    );
  }

  const statistics = createFlexibleGroup();

  const counts = createElement(
    'span',
    'muted',
    `${numberFormatter.format(correct)} / ${numberFormatter.format(total)}`
  );

  counts.setAttribute('aria-hidden', 'true');

  const accessibleCounts = createElement(
    'span',
    'sr-only',
    total === 0
      ? 'Henüz teslim yok.'
      : `${numberFormatter.format(total)} teslimden ` +
        `${numberFormatter.format(correct)} doğru yanıt.`
  );

  const percentage = createElement(
    'strong',
    '',
    formatPercent(percent)
  );

  percentage.setAttribute('aria-hidden', 'true');

  statistics.append(counts, accessibleCounts, percentage);
  header.append(headingGroup, statistics);

  card.append(header, createProgressBar(objective, isRecommended));

  return card;
}

function renderObjectives(objectives, recommendation) {
  const fragment = document.createDocumentFragment();

  objectives.forEach((objective, index) => {
    fragment.append(
      createObjectiveCard(objective, index, recommendation)
    );
  });

  elements.objectiveList.replaceChildren(fragment);
}

function renderSummary(summary, preset) {
  renderMetrics(summary);
  renderRecommendation(summary);
  renderObjectives(summary.objectives, summary.recommendation);

  elements.summaryContent.hidden = false;

  const presetLabel = API_MODE === 'mock'
    ? `${PRESET_LABELS[preset]}. `
    : '';

  elements.summaryStatus.textContent =
    `${presetLabel}Sınıf özeti güncellendi. ` +
    `${numberFormatter.format(summary.completed)} tamamlanan teslim. ` +
    `${summary.message || ''}`;
}

function createQuestionResult(question, index) {
  const item = createElement('li', 'question-result-row');

  const header = createElement('div', 'objective-head');

  const questionText = createElement(
    'h4',
    'question-result-text',
    `${index + 1}. ${question.text}`
  );

  const resultBadge = createElement(
    'span',
    question.correct
      ? 'badge badge-correct'
      : 'badge badge-wrong',
    question.correct ? 'Doğru' : 'Yanlış'
  );

  header.append(questionText, resultBadge);

  const answer = createElement('p', 'question-result-answer');
  answer.append(
    createElement('strong', '', 'Verilen yanıt: '),
    document.createTextNode(String(question.selectedChoice ?? 'Yanıt verilmedi'))
  );

  const objective = createElement('p', 'muted question-result-objective');
  objective.append(
    createElement('strong', '', 'Kazanım: '),
    document.createTextNode(question.objective.label)
  );

  item.append(header, answer, objective);

  return item;
}

function createStudentDetailCard(student, index) {
  const card = createElement('article', 'student-detail-card');
  const headingId = `student-detail-heading-${index + 1}`;

  card.setAttribute('aria-labelledby', headingId);

  const header = createElement(
    'div',
    'student-detail-head objective-head'
  );

  const identity = createElement('div', 'student-detail-identity');

  const heading = createElement(
    'h3',
    'student-detail-name',
    `Öğrenci No: ${student.studentNo} · ${student.name}`
  );

  heading.id = headingId;
  identity.append(heading);

  const metrics = createFlexibleGroup();

  const levelBadge = createElement(
    'span',
    'badge badge-neutral level-badge',
    LEVEL_LABELS[student.level] || student.level
  );

  const score = createElement(
    'strong',
    'student-detail-score',
    `Puan: ${numberFormatter.format(student.score)} / ` +
    `${numberFormatter.format(student.total)}`
  );

  metrics.append(levelBadge, score);
  header.append(identity, metrics);

  const questionList = createElement('ol', 'question-result-list');
  questionList.setAttribute('aria-label', 'Soru sonuçları');

  student.questions.forEach((question, questionIndex) => {
    questionList.append(createQuestionResult(question, questionIndex));
  });

  card.append(header, questionList);

  if (student.missingObjectives?.length > 0) {
    const missingSection = createElement(
      'div',
      'student-missing-objectives'
    );

    const missingHeading = createElement(
      'h4',
      '',
      'Eksik kazanımlar'
    );

    const badges = createFlexibleGroup();
    badges.classList.add('missing-objectives');
    badges.style.marginTop = '0.75rem';

    for (const objective of student.missingObjectives) {
      badges.append(
        createElement('span', 'badge badge-warning', objective.label)
      );
    }

    missingSection.append(missingHeading, badges);
    card.append(missingSection);
  }

  if (student.support?.text) {
    const support = createElement(
      'div',
      'alert alert-info student-support-note'
    );

    const note = createElement('p');

    note.append(
      createElement('strong', '', 'Destek ipucu: '),
      document.createTextNode(student.support.text)
    );

    support.append(note);
    card.append(support);
  }

  return card;
}

function renderStudentDetails(students) {
  const fragment = document.createDocumentFragment();

  if (students.length === 0) {
    fragment.append(
      createElement('p', 'muted', 'Henüz teslim eden öğrenci yok.')
    );
  } else {
    students.forEach((student, index) => {
      fragment.append(createStudentDetailCard(student, index));
    });
  }

  elements.studentDetailList.replaceChildren(fragment);
}

function renderDetailsError(error) {
  const alert = createElement('div', 'alert alert-danger');
  alert.setAttribute('role', 'alert');

  const content = createElement('div');

  const message = createElement(
    'p',
    '',
    error instanceof Error && error.message
      ? error.message
      : 'Öğrenci detayları yüklenemedi. Lütfen tekrar deneyin.'
  );

  const retry = createElement(
    'button',
    'btn btn-secondary',
    'Tekrar Dene'
  );

  retry.type = 'button';
  retry.style.marginTop = '1rem';

  retry.addEventListener('click', () => {
    if (detailsExpanded) {
      void loadStudentDetails();
    }
  });

  content.append(message, retry);
  alert.append(content);

  elements.studentDetailList.replaceChildren(alert);
}

function setDetailsExpanded(expanded) {
  detailsExpanded = expanded;

  elements.toggleDetailsButton.setAttribute(
    'aria-controls',
    'student-details-panel'
  );

  elements.toggleDetailsButton.setAttribute(
    'aria-expanded',
    String(expanded)
  );

  elements.toggleDetailsButton.textContent = expanded
    ? 'Detayları Gizle'
    : 'Detayları Görüntüle';

  elements.detailsPanel.hidden = !expanded;

  if (!expanded) {
    detailsRequestId += 1;
    elements.detailsPanel.setAttribute('aria-busy', 'false');
    elements.studentDetailList.replaceChildren();
  }
}

async function loadStudentDetails() {
  if (!selectedLessonId || !detailsExpanded) {
    return;
  }

  const requestId = ++detailsRequestId;
  const lessonId = selectedLessonId;
  const preset = selectedPreset;

  elements.detailsPanel.setAttribute('aria-busy', 'true');

  elements.studentDetailList.replaceChildren(
    createElement('p', 'muted', 'Öğrenci detayları yükleniyor…')
  );

  try {
    const { students } = await getStudentDetails({
      lessonId,
      preset
    });

    if (
      requestId !== detailsRequestId ||
      !detailsExpanded ||
      lessonId !== selectedLessonId ||
      preset !== selectedPreset
    ) {
      return;
    }

    renderStudentDetails(students);
  } catch (error) {
    if (requestId !== detailsRequestId || !detailsExpanded) {
      return;
    }

    renderDetailsError(error);
  } finally {
    if (requestId === detailsRequestId) {
      elements.detailsPanel.setAttribute('aria-busy', 'false');
    }
  }
}

function handleDetailsToggle() {
  if (catalogLoading || summaryLoading || !selectedLessonId) {
    return;
  }

  setDetailsExpanded(!detailsExpanded);

  if (detailsExpanded) {
    void loadStudentDetails();
  }
}

async function loadSummary() {
  if (!selectedLessonId) {
    return;
  }

  const requestId = ++summaryRequestId;
  const lessonId = selectedLessonId;
  const preset = selectedPreset;

  detailsRequestId += 1;

  summaryLoading = true;
  hideError();

  elements.summaryContent.hidden = true;
  elements.summaryStatus.textContent = 'Sınıf özeti yükleniyor…';
  elements.studentDetailList.replaceChildren();
  elements.detailsPanel.setAttribute('aria-busy', 'false');

  updateLoadingState();

  try {
    const summary = await getSummary({
      lessonId,
      preset
    });

    if (
      requestId !== summaryRequestId ||
      lessonId !== selectedLessonId ||
      preset !== selectedPreset
    ) {
      return;
    }

    renderSummary(summary, preset);

    if (detailsExpanded) {
      void loadStudentDetails();
    }
  } catch (error) {
    if (requestId !== summaryRequestId) {
      return;
    }

    showError(error);
  } finally {
    if (requestId === summaryRequestId) {
      summaryLoading = false;
      updateLoadingState();
    }
  }
}

function selectLesson(lesson, showWarning = false) {
  selectedLessonId = lesson.id;

  renderLessonWarning(showWarning);
  renderSelectedLesson(lesson);

  void loadSummary();
}

async function loadLessonCatalog() {
  const requestId = ++catalogRequestId;

  summaryRequestId += 1;
  detailsRequestId += 1;

  catalogLoading = true;
  summaryLoading = false;

  hideError();
  renderLessonWarning(false);

  elements.summaryContent.hidden = true;
  elements.summaryStatus.textContent = 'Konular yükleniyor…';

  updateLoadingState();

  try {
    const url = new URL(window.location.href);
    const requestedId = url.searchParams.get('lesson');

    const result = await listLessons();

    if (requestId !== catalogRequestId) {
      return;
    }

    const availableLessons = [...result.lessons];

    const requestedLesson = availableLessons.find(
      lesson => lesson.id === requestedId
    );

    let selectedLesson = requestedLesson;

    if (!selectedLesson) {
      const activeLesson = await getActiveLesson();

      if (requestId !== catalogRequestId) {
        return;
      }

      selectedLesson = availableLessons.find(
        lesson => lesson.id === activeLesson.id
      );

      if (!selectedLesson) {
        availableLessons.unshift(activeLesson);
        selectedLesson = activeLesson;
      }
    }

    lessons = availableLessons;

    renderSubjectOptions(getLessonSubject(selectedLesson));

    catalogLoading = false;

    selectLesson(
      selectedLesson,
      requestedId !== null && !requestedLesson
    );
  } catch (error) {
    if (requestId !== catalogRequestId) {
      return;
    }

    selectedLessonId = null;
    lessons = [];

    elements.lessonTitle.textContent = 'Ders bilgisi yüklenemedi.';

    const option = createOption('', 'Konular yüklenemedi');
    option.disabled = true;
    option.selected = true;

    elements.lessonSelect.replaceChildren(option);

    showError(error);
  } finally {
    if (requestId === catalogRequestId) {
      catalogLoading = false;
      updateLoadingState();
    }
  }
}

function handleSubjectChange() {
  const subject = elements.subjectSelect.value;

  const lesson = lessons.find(
    entry => getLessonSubject(entry) === subject
  );

  if (!lesson) {
    return;
  }

  selectLesson(lesson);
}

function handleLessonChange() {
  const lessonId = elements.lessonSelect.value;

  const lesson = lessons.find(
    entry => entry.id === lessonId
  );

  if (!lesson) {
    return;
  }

  selectLesson(lesson);
}

function handlePresetChange(event) {
  const preset = event.currentTarget.dataset.preset;

  if (
    API_MODE !== 'mock' ||
    !Object.prototype.hasOwnProperty.call(PRESET_LABELS, preset) ||
    !selectedLessonId ||
    catalogLoading
  ) {
    return;
  }

  selectedPreset = preset;

  updatePresetButtons();

  void loadSummary();
}

function handleRefresh() {
  if (catalogLoading || summaryLoading) {
    return;
  }

  if (!getSelectedLesson()) {
    void loadLessonCatalog();
    return;
  }

  void loadSummary();
}

function handleRetry() {
  if (catalogLoading || summaryLoading) {
    return;
  }

  void loadLessonCatalog();
}

function registerServiceWorker() {
  if (
    !('serviceWorker' in navigator) ||
    !['http:', 'https:'].includes(window.location.protocol)
  ) {
    return;
  }

  navigator.serviceWorker.register('./sw.js').catch(() => {
    // Çevrimdışı desteğin kullanılamaması raporu engellemez.
  });
}

function initialize() {
  const isMock = API_MODE === 'mock';

  elements.modeBadge.textContent = isMock
    ? 'Örnek Veri Modu'
    : 'Canlı Veri Modu';

  elements.demoControls.hidden = !isMock;
  elements.summaryLink.setAttribute('aria-current', 'page');

  setDetailsExpanded(false);
  updatePresetButtons();

  elements.subjectSelect.addEventListener(
    'change',
    handleSubjectChange
  );

  elements.lessonSelect.addEventListener(
    'change',
    handleLessonChange
  );

  elements.refreshButton.addEventListener('click', handleRefresh);
  elements.retryButton.addEventListener('click', handleRetry);

  elements.toggleDetailsButton.addEventListener(
    'click',
    handleDetailsToggle
  );

  if (isMock) {
    for (const button of elements.presetButtons) {
      button.addEventListener('click', handlePresetChange);
    }
  }

  window.addEventListener('popstate', () => {
    void loadLessonCatalog();
  });

  registerServiceWorker();

  void loadLessonCatalog();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialize, { once: true });
} else {
  initialize();
}
