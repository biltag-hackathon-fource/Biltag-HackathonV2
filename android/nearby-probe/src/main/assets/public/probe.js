import { createPractice } from './fractions.js';
import { encodeLevelPacket, encodeQuestionPacket, inspectPacket, decodePacket } from './packet.js';

const plugin = window.Capacitor?.Plugins?.TekTahtaNearby;
const get = id => document.getElementById(id);
const isQuiz = () => get('editor').elements.kind.value === 'quiz';
let received = null;
let busy = false;

function status(message = '', state = '') {
  get('status').textContent = message;
  get('status').dataset.state = state;
}

function describe(code) {
  const info = inspectPacket(code);
  if (!info.encrypted || !['standard', 'questions'].includes(info.level)) {
    throw new Error('Şifreli bir ders notu veya soru paketi bekleniyordu.');
  }
  get('details').textContent = 'TT1E-' + info.prefix + ' · ' + info.length + ' bayt · Kontrol değeri ' + info.checksum;
  get('details').hidden = false;
  return info.level === 'questions' ? 'Soru paketi' : 'Ders notu';
}

function selectRole(teacher) {
  get('teacher').setAttribute('aria-pressed', String(teacher));
  get('student').setAttribute('aria-pressed', String(!teacher));
  get('title').textContent = teacher ? 'Materyal paylaş' : 'Materyal al';
  get('editor').hidden = !teacher;
  get('finder').hidden = teacher;
  get('key').value = '';
  status();
}

function reset() {
  received = null;
  for (const id of ['details', 'lesson', 'unlock', 'cancel', 'reset']) get(id).hidden = true;
  get('lesson').replaceChildren();
  get('pass').value = '';
  get('roles').hidden = false;
  selectRole(get('teacher').getAttribute('aria-pressed') === 'true');
  window.scrollTo(0, 0);
}

function updateEditor() {
  get('note').hidden = isQuiz();
  get('quiz').hidden = !isQuiz();
  get('send').textContent = !isQuiz() ? 'Notu gönder'
    : get('questions').childElementCount === 1 ? 'Soruyu gönder' : 'Soruları gönder';
  for (const [index, row] of [...get('questions').children].entries()) {
    row.querySelector('legend').textContent = (index + 1) + '. soru';
    row.querySelector('.remove').hidden = get('questions').childElementCount === 1;
  }
}

function addQuestion() {
  const row = get('question-template').content.firstElementChild.cloneNode(true);
  for (const letter of 'ABCD') {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.placeholder = letter === 'A' || letter === 'B' ? 'Seçenek' : 'İsteğe bağlı';
    label.append(letter, input);
    row.querySelector('.choices').append(label);
  }
  row.querySelector('.remove').onclick = () => {
    row.remove();
    updateEditor();
  };
  get('questions').append(row);
  updateEditor();
  return row;
}

function invalid(field, message) {
  field.setCustomValidity(message);
  field.reportValidity();
  field.setCustomValidity('');
  return null;
}

function readQuestions() {
  const questions = [];
  for (const row of get('questions').children) {
    const prompt = row.querySelector('textarea');
    const text = prompt.value.trim();
    if (!text) return invalid(prompt, 'Soru metnini yazın.');
    const inputs = [...row.querySelectorAll('input')];
    const choices = [];
    for (const [index, field] of inputs.entries()) {
      const choice = field.value.trim();
      if (!choice && index < 2) return invalid(field, 'A ve B seçeneklerini doldurun.');
      if (!choice) continue;
      if (index !== choices.length) return invalid(inputs[choices.length], 'Önce bu seçeneği doldurun.');
      if (choices.includes(choice)) return invalid(field, 'Farklı bir seçenek yazın.');
      choices.push(choice);
    }
    questions.push({ text, choices });
  }
  return questions;
}

function draft() {
  const lessonId = 'nearby-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
  if (isQuiz()) {
    const questions = readQuestions();
    return questions && { lessonId, questions };
  }
  const material = get('material').value.trim();
  if (!material) return invalid(get('material'), 'Göndermek istediğiniz notu yazın.');
  return { lessonId, title: get('subject').value.trim() || 'Ders notu', level: 'standard', material };
}

async function start(role) {
  if (busy) return;
  const passcode = get('key').value.trim();
  const data = role === 'send' ? draft() : null;
  if (role === 'send' && !data) return;
  if (data && passcode.length < 4) return invalid(get('key'), 'En az 4 karakterlik bir ders şifresi yazın.');
  busy = true;
  get('key').value = '';
  document.activeElement?.blur();
  get('roles').hidden = true;
  window.scrollTo(0, 0);
  status('İzinler ve uçak modu kontrol ediliyor…');
  try {
    const request = { role };
    let kind;
    if (data) {
      if (new TextEncoder().encode(JSON.stringify(data)).length > 480 * 1024) {
        throw new Error('Materyal çok uzun. Daha kısa parçalara ayırın.');
      }
      const encode = data.questions ? encodeQuestionPacket : encodeLevelPacket;
      request.code = await encode(data, { passcode });
      if (request.code.length > 32768) throw new Error('Materyal 32 KiB sınırını aşıyor. Kısaltıp yeniden gönderin.');
      kind = describe(request.code);
    }
    get('cancel').hidden = false;
    const result = await plugin.start(request);
    if (role === 'receive') {
      kind = describe(result.code);
      received = result.code;
      get('unlock').hidden = false;
      status(kind + ' alındı. İki ekrandaki kontrol değerini karşılaştırın.');
    } else {
      status(kind + ' gönderildi. Öğrenci kendi telefonunda ders şifresiyle açabilir.', 'done');
    }
  } catch (e) {
    status(e.message || 'Aktarım başarısız.', 'error');
  } finally {
    busy = false;
    get('cancel').hidden = true;
    get('reset').hidden = false;
  }
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function showPacket(packet) {
  const lesson = get('lesson');
  lesson.replaceChildren();
  if (packet.level === 'standard') {
    lesson.append(element('h2', packet.title), element('p', packet.material));
    status('Ders notu açıldı.', 'done');
  } else {
    lesson.append(element('h2', 'Sorular'), element('p', 'Yanıtlarını bu ekranda işaretleyebilirsin. Seçimlerin öğretmene gönderilmez.'));
    for (const [index, question] of packet.questions.entries()) {
      const group = document.createElement('fieldset');
      group.className = 'question';
      group.append(element('legend', (index + 1) + '. ' + question.text));
      for (const [i, choice] of question.choices.entries()) {
        const label = document.createElement('label');
        label.className = 'answer';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'answer-' + index;
        label.append(input, String.fromCharCode(65 + i) + ') ' + choice);
        group.append(label);
      }
      lesson.append(group);
    }
    status('Soru paketi açıldı.', 'done');
  }
  lesson.hidden = false;
}

get('unlock').onsubmit = async event => {
  event.preventDefault();
  if (busy || !received) return;
  busy = true;
  get('open').disabled = get('reset').disabled = true;
  const passcode = get('pass').value;
  get('pass').value = '';
  try {
    const packet = await decodePacket(received, { passcode });
    showPacket(packet);
    get('unlock').hidden = true;
    received = null;
    window.scrollTo(0, 0);
  } catch (e) {
    status(e.message || 'Materyal açılamadı.', 'error');
  } finally {
    busy = false;
    get('open').disabled = get('reset').disabled = false;
  }
};

get('editor').onsubmit = event => { event.preventDefault(); start('send'); };
get('teacher').onclick = () => selectRole(true);
get('student').onclick = () => selectRole(false);
get('editor').elements.kind.forEach(input => { input.onchange = updateEditor; });
get('example').onclick = () => {
  const sample = createPractice('2/4 + 5/7');
  if (!get('subject').value.trim()) get('subject').value = sample.expression;
  get('material').value = sample.levels.standard;
  get('example').hidden = true;
};
get('material').oninput = () => { get('example').hidden = Boolean(get('material').value.trim()); };
get('add').onclick = () => addQuestion().querySelector('textarea').focus();
get('receive').onclick = () => start('receive');
get('reset').onclick = reset;
get('cancel').onclick = () => plugin.cancel();
if (plugin && window.crypto?.subtle) {
  plugin.addListener('progress', e => {
    if (!get('cancel').hidden) status(e.message);
  });
  addQuestion();
  reset();
} else {
  status('Nearby veya şifreleme başlatılamadı. Deneme APK’sını Android’de açın.', 'error');
}
