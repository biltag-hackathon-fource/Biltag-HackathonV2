import {
  API_MODE,
  listLessons,
  getSummary,
  getStudentDetails,
  seedSampleLesson,
  getApiBaseUrl,
  isNativeMobile
} from './api.js';

const byId = id => document.getElementById(id);

const elements = {
  modeBadge: byId('mode-badge'),
  studentLink: byId('student-link'),
  summaryLink: byId('summary-link'),
  noLessonsCard: byId('no-lessons-card'),
  seedButton: byId('seed-sample-btn'),
  lessonCard: byId('lesson-heading').closest('section'),
  lessonTitle: byId('lesson-title'),
  subjectSelect: byId('subject-select'),
  lessonSelect: byId('lesson-select'),
  lessonWarning: byId('lesson-warning'),
  lessonWarningMessage: byId('lesson-warning-message'),
  refreshButton: byId('refresh-button'),
  demoControls: byId('demo-controls'),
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

const numberFormatter = new Intl.NumberFormat('tr-TR');

let lessons = [];
let selectedLessonId = null;
let detailsExpanded = false;
let catalogLoading = false;
let summaryLoading = false;
let seedLoading = false;
let catalogRequestId = 0;
let summaryRequestId = 0;
let detailsRequestId = 0;
let retryAction = null;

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
  option.value = String(value);
  return option;
}

function createFlexibleGroup() {
  const group = createElement('div', 'actions-row');
  group.style.display = 'flex';
  group.style.flexWrap = 'wrap';
  group.style.alignItems = 'center';
  group.style.gap = '0.75rem';
  return group;
}

function formatPercent(value) {
  return Number.isFinite(value)
    ? `%${numberFormatter.format(Math.round(value))}`
    : '—';
}

function calculateAverage(objectives) {
  let correct = 0;
  let total = 0;

  for (const objective of objectives) {
    correct += Number(objective.correct) || 0;
    total += Number(objective.total) || 0;
  }

  return total > 0 ? Math.round((correct * 100) / total) : null;
}

function getObjectivePercent(objective) {
  const total = Number(objective.total) || 0;

  if (total <= 0) {
    return null;
  }

  const value = Number.isFinite(objective.percent)
    ? objective.percent
    : ((Number(objective.correct) || 0) * 100) / total;

  return Math.max(0, Math.min(100, value));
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

function getErrorMessage(error, fallback) {
  return typeof error?.message === 'string' && error.message.trim()
    ? error.message
    : fallback;
}

function updateLessonLinks(lessonId) {
  const studentUrl = new URL('./ogrenci.html', window.location.href);
  const summaryUrl = new URL('./sinif-ozeti.html', window.location.href);

  if (lessonId !== null && lessonId !== undefined) {
    studentUrl.searchParams.set('lesson', String(lessonId));
    summaryUrl.searchParams.set('lesson', String(lessonId));
  }

  elements.studentLink.href = studentUrl.href;
  elements.summaryLink.href = summaryUrl.href;
}

function updateLessonUrl(lessonId) {
  const url = new URL(window.location.href);

  if (lessonId === null || lessonId === undefined) {
    url.searchParams.delete('lesson');
  } else {
    url.searchParams.set('lesson', String(lessonId));
  }

  if (url.href === window.location.href) {
    return;
  }

  try {
    window.history.replaceState(window.history.state, '', url.href);
  } catch {
    // Yerel dosya önizlemelerinde URL değişikliği engellenebilir.
  }
}

function renderLessonWarning(show) {
  elements.lessonWarning.hidden = !show;

  if (show) {
    elements.lessonWarningMessage.textContent =
      'Bağlantıdaki ders bulunamadı. Kayıtlı derslerinizden biri gösteriliyor.';
  }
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

  elements.lessonSelect.replaceChildren(fragment);
  elements.lessonSelect.value = String(lessonId);
}

function renderSelectedLesson(lesson) {
  const subject = getLessonSubject(lesson);

  elements.lessonTitle.textContent =
    `${subject} · ${getLessonTitle(lesson)}`;

  renderSubjectOptions(subject);
  renderLessonOptions(subject, lesson.id);
  updateLessonLinks(lesson.id);
  updateLessonUrl(lesson.id);
}

function updateLoadingState() {
  const busy = catalogLoading || summaryLoading || seedLoading;
  const hasLesson = selectedLessonId !== null;

  elements.loadingAlert.hidden = !busy;
  elements.subjectSelect.disabled =
    catalogLoading || seedLoading || lessons.length === 0;

  elements.lessonSelect.disabled =
    catalogLoading || seedLoading || lessons.length === 0;

  elements.refreshButton.disabled = busy || !hasLesson;
  elements.retryButton.disabled = busy;
  elements.seedButton.disabled = busy;
  elements.toggleDetailsButton.disabled = busy || !hasLesson;

  elements.summaryContent.setAttribute('aria-busy', String(busy));
  elements.noLessonsCard.setAttribute('aria-busy', String(seedLoading));
  elements.seedButton.setAttribute('aria-busy', String(seedLoading));
}

function hideError() {
  elements.errorAlert.hidden = true;
  elements.errorMessage.textContent = '';
  retryAction = null;
}

function showError(error, action, fallback) {
  const message = getErrorMessage(error, fallback);

  retryAction = action;
  elements.errorMessage.textContent = message;
  elements.errorAlert.hidden = false;
  elements.summaryStatus.textContent = message;
}

function renderEmptyCatalog() {
  selectedLessonId = null;
  summaryRequestId += 1;
  summaryLoading = false;

  setDetailsExpanded(false);

  elements.lessonCard.hidden = true;
  elements.noLessonsCard.hidden = false;
  elements.summaryContent.hidden = true;
  elements.subjectSelect.replaceChildren();
  elements.lessonSelect.replaceChildren();
  elements.objectiveList.replaceChildren();
  elements.lessonTitle.textContent = 'Henüz kayıtlı ders yok.';
  elements.summaryStatus.textContent = 'Henüz kayıtlı ders yok.';

  renderLessonWarning(false);
  updateLessonLinks(null);
  updateLessonUrl(null);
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
  const { completed, recommendation, message, objectives } = summary;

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
      'Mevcut sonuçlara göre tekrar önerilen bir kazanım bulunmuyor.';

    return;
  }

  elements.banner.className = 'alert alert-warning';
  elements.recommendationTitle.textContent =
    message || `Tekrar önerisi: ${recommendation.label}`;

  const objective = objectives.find(
    entry => entry.id === recommendation.id
  );

  if (objective && objective.total > 0) {
    elements.recommendationDescription.textContent =
      `Bu kazanımda ${numberFormatter.format(objective.total)} yanıttan ` +
      `${numberFormatter.format(objective.correct)} tanesi doğru ` +
      `(${formatPercent(getObjectivePercent(objective))}). ` +
      'Bir sonraki derste bu kazanıma yönelik kısa bir tekrar yapabilirsiniz.';
  } else {
    elements.recommendationDescription.textContent =
      'Bir sonraki derste bu kazanıma yönelik kısa bir tekrar yapabilirsiniz.';
  }
}

function createProgressBar(objective, isRecommended) {
  const track = createElement('div', 'progress-track');
  const fill = createElement('div', 'progress-fill');
  const percent = getObjectivePercent(objective);
  const value = percent ?? 0;

  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', `${objective.label} başarı oranı`);
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', String(value));

  track.setAttribute(
    'aria-valuetext',
    percent === null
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

function createObjectiveCard(objective, index, recommendation) {
  const card = createElement('article', 'objective-card');
  const headingId = `objective-heading-${index + 1}`;
  const isRecommended =
    recommendation != null && objective.id === recommendation.id;

  card.setAttribute('role', 'listitem');
  card.setAttribute('aria-labelledby', headingId);

  if (isRecommended) {
    card.classList.add('is-recommended');
  }

  const header = createElement('div', 'objective-head');
  const heading = createElement('h3', 'objective-title', objective.label);
  heading.id = headingId;

  const metrics = createFlexibleGroup();

  if (isRecommended) {
    metrics.append(
      createElement('span', 'badge badge-warning', 'Tekrar öneriliyor')
    );
  }

  metrics.append(
    createElement(
      'strong',
      'objective-percent',
      formatPercent(getObjectivePercent(objective))
    )
  );

  header.append(heading, metrics);

  const description = createElement(
    'p',
    'muted objective-meta',
    objective.total > 0
      ? `${numberFormatter.format(objective.correct)} doğru / ` +
        `${numberFormatter.format(objective.total)} yanıt`
      : 'Henüz yanıt yok.'
  );

  card.append(
    header,
    createProgressBar(objective, isRecommended),
    description
  );

  return card;
}

function renderObjectives(objectives, recommendation) {
  const fragment = document.createDocumentFragment();

  if (objectives.length === 0) {
    const empty = createElement(
      'p',
      'muted',
      'Henüz kazanım sonucu bulunmuyor.'
    );

    empty.setAttribute('role', 'listitem');
    fragment.append(empty);
  } else {
    objectives.forEach((objective, index) => {
      fragment.append(
        createObjectiveCard(objective, index, recommendation)
      );
    });
  }

  elements.objectiveList.replaceChildren(fragment);
}

function renderSummary(summary) {
  if (!summary || !Array.isArray(summary.objectives)) {
    throw new Error('Sınıf özeti verileri okunamadı.');
  }

  renderMetrics(summary);
  renderRecommendation(summary);
  renderObjectives(summary.objectives, summary.recommendation);

  elements.summaryContent.hidden = false;
  elements.summaryStatus.textContent =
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
    document.createTextNode(
      String(question.selectedChoice ?? 'Yanıt verilmedi')
    )
  );

  const objective = createElement(
    'p',
    'muted question-result-objective'
  );

  objective.append(
    createElement('strong', '', 'Kazanım: '),
    document.createTextNode(
      String(question.objective?.label ?? 'Belirtilmedi')
    )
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
    LEVEL_LABELS[student.level] || student.level || 'Seviye belirtilmedi'
  );

  const score = createElement(
    'strong',
    'student-detail-score',
    `Puan: ${numberFormatter.format(student.score)} / ` +
    `${numberFormatter.format(student.total)}`
  );

  metrics.append(levelBadge, score);
  header.append(identity, metrics);
  card.append(header);

  const questionList = createElement('ol', 'question-result-list');
  questionList.setAttribute('aria-label', 'Soru sonuçları');

  if (Array.isArray(student.questions) && student.questions.length > 0) {
    student.questions.forEach((question, questionIndex) => {
      questionList.append(
        createQuestionResult(question, questionIndex)
      );
    });

    card.append(questionList);
  } else {
    card.append(
      createElement('p', 'muted', 'Soru sonucu bulunmuyor.')
    );
  }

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
      document.createTextNode(String(student.support.text))
    );

    support.append(note);
    card.append(support);
  }

  return card;
}

function renderStudentDetails(students) {
  if (!Array.isArray(students)) {
    throw new Error('Öğrenci detayları okunamadı.');
  }

  const fragment = document.createDocumentFragment();

  if (students.length === 0) {
    const empty = createElement('div', 'alert alert-info');

    empty.append(
      createElement(
        'p',
        '',
        'Henüz teslim yapan öğrenci bulunmuyor.'
      )
    );

    fragment.append(empty);
  } else {
    students.forEach((student, index) => {
      fragment.append(createStudentDetailCard(student, index));
    });
  }

  elements.studentDetailList.replaceChildren(fragment);

  elements.summaryStatus.textContent =
    students.length === 0
      ? 'Henüz teslim yapan öğrenci bulunmuyor.'
      : `${numberFormatter.format(students.length)} öğrencinin detayları yüklendi.`;
}

function renderDetailsError(error) {
  const alert = createElement('div', 'alert alert-danger');
  alert.setAttribute('role', 'alert');

  const message = createElement(
    'p',
    '',
    getErrorMessage(error, 'Öğrenci detayları yüklenemedi.')
  );

  const retryButton = createElement(
    'button',
    'btn btn-secondary',
    'Tekrar Dene'
  );

  retryButton.type = 'button';
  retryButton.addEventListener('click', () => {
    void loadStudentDetails();
  });

  alert.append(message, retryButton);
  elements.studentDetailList.replaceChildren(alert);
  elements.summaryStatus.textContent = message.textContent;
}

function setDetailsExpanded(expanded) {
  detailsExpanded = expanded;

  elements.toggleDetailsButton.setAttribute(
    'aria-expanded',
    String(expanded)
  );

  elements.toggleDetailsButton.setAttribute(
    'aria-controls',
    'student-details-panel'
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
  if (!detailsExpanded || selectedLessonId === null) {
    return;
  }

  const requestId = ++detailsRequestId;
  const lessonId = selectedLessonId;

  const loading = createElement(
    'p',
    'muted',
    'Öğrenci detayları yükleniyor…'
  );

  loading.setAttribute('role', 'status');

  elements.detailsPanel.setAttribute('aria-busy', 'true');
  elements.studentDetailList.replaceChildren(loading);

  try {
    const { students } = await getStudentDetails({ lessonId });

    if (
      requestId !== detailsRequestId ||
      lessonId !== selectedLessonId ||
      !detailsExpanded
    ) {
      return;
    }

    renderStudentDetails(students);
  } catch (error) {
    if (
      requestId !== detailsRequestId ||
      lessonId !== selectedLessonId ||
      !detailsExpanded
    ) {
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
  if (
    selectedLessonId === null ||
    summaryLoading ||
    catalogLoading ||
    seedLoading
  ) {
    return;
  }

  setDetailsExpanded(!detailsExpanded);

  if (detailsExpanded) {
    void loadStudentDetails();
  } else {
    elements.summaryStatus.textContent = 'Öğrenci detayları gizlendi.';
  }
}

async function loadSummary() {
  if (selectedLessonId === null) {
    return;
  }

  const requestId = ++summaryRequestId;
  const lessonId = selectedLessonId;
  const reloadDetails = detailsExpanded;

  detailsRequestId += 1;
  elements.studentDetailList.replaceChildren();
  elements.detailsPanel.setAttribute('aria-busy', 'false');

  summaryLoading = true;
  hideError();

  elements.summaryContent.hidden = true;
  elements.summaryStatus.textContent = 'Sınıf özeti yükleniyor…';

  updateLoadingState();

  try {
    const summary = await getSummary({ lessonId });

    if (
      requestId !== summaryRequestId ||
      lessonId !== selectedLessonId
    ) {
      return;
    }

    renderSummary(summary);

    if (reloadDetails && detailsExpanded) {
      void loadStudentDetails();
    }
  } catch (error) {
    if (
      requestId !== summaryRequestId ||
      lessonId !== selectedLessonId
    ) {
      return;
    }

    elements.summaryContent.hidden = true;
    setDetailsExpanded(false);

    showError(
      error,
      loadSummary,
      'Sınıf özeti yüklenemedi. Lütfen tekrar deneyin.'
    );
  } finally {
    if (requestId === summaryRequestId) {
      summaryLoading = false;
      updateLoadingState();
    }
  }
}

function selectLesson(lesson, showWarning = false) {
  if (!lesson) {
    return;
  }

  setDetailsExpanded(false);

  selectedLessonId = lesson.id;

  elements.noLessonsCard.hidden = true;
  elements.lessonCard.hidden = false;

  renderSelectedLesson(lesson);
  renderLessonWarning(showWarning);

  void loadSummary();
}

async function loadLessonCatalog(preferredLessonId = null) {
  const requestId = ++catalogRequestId;

  summaryRequestId += 1;
  summaryLoading = false;
  catalogLoading = true;

  setDetailsExpanded(false);
  hideError();
  renderLessonWarning(false);

  elements.summaryContent.hidden = true;
  elements.noLessonsCard.hidden = true;
  elements.lessonCard.hidden = false;
  elements.lessonTitle.textContent = 'Ders bilgisi yükleniyor…';
  elements.summaryStatus.textContent = 'Dersler yükleniyor…';

  updateLoadingState();

  try {
    const result = await listLessons();

    if (requestId !== catalogRequestId) {
      return;
    }

    if (!Array.isArray(result?.lessons)) {
      throw new Error('Ders listesi okunamadı.');
    }

    lessons = result.lessons;

    if (lessons.length === 0) {
      renderEmptyCatalog();
      return;
    }

    const requestedId =
      preferredLessonId ??
      new URL(window.location.href).searchParams.get('lesson');

    const requestedLesson = requestedId !== null
      ? lessons.find(lesson => String(lesson.id) === String(requestedId))
      : null;

    const lesson = requestedLesson || getSelectedLesson() || lessons[0];

    const showWarning =
      requestedId !== null &&
      requestedId !== '' &&
      !requestedLesson;

    selectLesson(lesson, showWarning);
  } catch (error) {
    if (requestId !== catalogRequestId) {
      return;
    }

    lessons = [];
    selectedLessonId = null;

    elements.noLessonsCard.hidden = true;
    elements.lessonCard.hidden = true;
    elements.summaryContent.hidden = true;
    elements.subjectSelect.replaceChildren();
    elements.lessonSelect.replaceChildren();

    showError(
      error,
      () => loadLessonCatalog(preferredLessonId),
      'Dersler yüklenemedi. Lütfen tekrar deneyin.'
    );
  } finally {
    if (requestId === catalogRequestId) {
      catalogLoading = false;
      updateLoadingState();
    }
  }
}

async function handleSeedSampleLesson() {
  if (
    seedLoading ||
    catalogLoading ||
    lessons.length !== 0 ||
    elements.noLessonsCard.hidden
  ) {
    return;
  }

  const originalLabel = elements.seedButton.textContent.trim();

  seedLoading = true;
  hideError();

  elements.seedButton.textContent = 'Örnek oluşturuluyor…';
  elements.summaryStatus.textContent = 'Hazır örnek ders oluşturuluyor…';

  updateLoadingState();

  try {
    const lesson = await seedSampleLesson();

    elements.summaryStatus.textContent = 'Hazır örnek ders oluşturuldu.';

    await loadLessonCatalog(lesson?.id ?? null);
  } catch (error) {
    showError(
      error,
      () => loadLessonCatalog(),
      'Hazır örnek ders oluşturulamadı. Lütfen tekrar deneyin.'
    );
  } finally {
    seedLoading = false;
    elements.seedButton.textContent = originalLabel || 'Hazır Örnek Oluştur';
    updateLoadingState();
  }
}

function handleSubjectChange() {
  const subject = elements.subjectSelect.value;

  const lesson = lessons.find(
    entry => getLessonSubject(entry) === subject
  );

  if (lesson) {
    selectLesson(lesson);
  }
}

function handleLessonChange() {
  const lessonId = elements.lessonSelect.value;

  const lesson = lessons.find(
    entry => String(entry.id) === lessonId
  );

  if (lesson) {
    selectLesson(lesson);
  }
}

function handleRefresh() {
  if (catalogLoading || summaryLoading || seedLoading) {
    return;
  }

  if (getSelectedLesson()) {
    void loadSummary();
  } else {
    void loadLessonCatalog();
  }
}

function handleRetry() {
  if (catalogLoading || summaryLoading || seedLoading) {
    return;
  }

  const action = retryAction;

  if (typeof action === 'function') {
    void action();
  } else {
    void loadLessonCatalog();
  }
}

function updateModeBadge() {
  elements.modeBadge.textContent = isNativeMobile() && !getApiBaseUrl()
    ? 'Çevrimdışı'
    : 'Canlı Bağlantı';
}

function registerServiceWorker() {
  if (
    !('serviceWorker' in navigator) ||
    !['http:', 'https:'].includes(window.location.protocol)
  ) {
    return;
  }

  if (isNativeMobile()) {
    navigator.serviceWorker.getRegistrations()
      .then(registrations => Promise.all(registrations.map(reg => reg.unregister())))
      .catch(() => {});
    return;
  }

  navigator.serviceWorker.register('./sw.js').catch(error => {
    console.warn('Servis çalışanı kaydedilemedi.', error);
  });
}

function initialize() {
  updateModeBadge();
  elements.demoControls.hidden = API_MODE === 'api';

  elements.noLessonsCard.hidden = true;
  elements.summaryContent.hidden = true;

  setDetailsExpanded(false);
  hideError();
  renderLessonWarning(false);

  elements.subjectSelect.addEventListener('change', handleSubjectChange);
  elements.lessonSelect.addEventListener('change', handleLessonChange);
  elements.refreshButton.addEventListener('click', handleRefresh);
  elements.retryButton.addEventListener('click', handleRetry);
  elements.toggleDetailsButton.addEventListener('click', handleDetailsToggle);
  elements.seedButton.addEventListener('click', handleSeedSampleLesson);

  if (isNativeMobile() && !getApiBaseUrl()) {
    elements.loadingAlert.hidden = true;
    elements.summaryStatus.textContent = 'Sınıf özeti için öğretmen sunucusu bağlantısı gereklidir.';
    elements.lessonTitle.textContent = 'Çevrimiçi bağlantı bekleniyor';
    registerServiceWorker();
    return;
  }

  void loadLessonCatalog();

  registerServiceWorker();
}

initialize();
