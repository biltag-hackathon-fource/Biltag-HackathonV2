import { encodeLevelPacket, encodeQuestionPacket, inspectPacket, decodePacket } from './packet.js';
import { createPractice } from './fractions.js';

const plugin = globalThis.Capacitor?.Plugins?.TekTahtaNearby;
export const nearbyAvailable = Boolean(plugin);
const get = name => document.getElementById('nearby-' + name);
const kinds = { T: 'Temel anlatım', S: 'Ders notu', I: 'İleri anlatım', Q: 'Soru paketi' };

function status(text, error = false) {
  const box = get('status');
  box.textContent = text;
  box.toggleAttribute('data-error', error);
  if (text) box.scrollIntoView({ block: 'nearest' });
}

function describe(code) {
  const info = inspectPacket(code);
  if (!info.encrypted || !kinds[info.prefix]) throw new Error('Şifreli bir ders notu veya soru paketi gerekli.');
  return kinds[info.prefix] + ' · ' + info.length + ' bayt · Kontrol değeri ' + info.checksum;
}

// Her ekranda tek bir aktarım yürür. İptal edilen denemenin sonucu tekrar açılan pencereye taşınmaz.
function setup(onClose) {
  const dialog = get('dialog');
  let transferring = false;
  const stop = () => {
    if (transferring) void plugin.cancel().catch(() => {});
  };
  get('close').onclick = () => dialog.close();
  get('cancel').onclick = stop;
  dialog.onclose = () => {
    stop();
    get('key').value = '';
    onClose?.();
  };
  plugin.addListener('progress', ({ message }) => {
    if (dialog.open && transferring) status(message);
  });
  return async request => {
    transferring = true;
    get('cancel').hidden = false;
    status('Yakındaki cihaz izinleri kontrol ediliyor…');
    try {
      return await plugin.start(request);
    } finally {
      transferring = false;
      get('cancel').hidden = true;
    }
  };
}

function questionEditor() {
  const container = get('questions');
  let rowCounter = 0;
  function numberRows() {
    [...container.children].forEach((row, i) => {
      row.querySelector('legend').textContent = (i + 1) + '. soru';
      row.querySelector('button').hidden = container.childElementCount === 1;
    });
  }
  function add() {
    const row = get('template').content.firstElementChild.cloneNode(true);
    const group = 'nearby-key-' + (rowCounter += 1);
    for (const letter of 'ABCD') {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.className = 'input';
      input.placeholder = 'AB'.includes(letter) ? 'Seçenek' : 'İsteğe bağlı';
      const pick = document.createElement('input');
      pick.type = 'radio';
      pick.name = group;
      pick.value = String('ABCD'.indexOf(letter));
      pick.setAttribute('aria-label', letter + ' seçeneği doğru cevap');
      label.append(pick, letter, input);
      row.querySelector('.nearby-choices').append(label);
    }
    row.querySelector('button').onclick = () => { row.remove(); numberRows(); };
    container.append(row);
    numberRows();
    return row;
  }
  add();
  get('add').onclick = () => add().querySelector('textarea').focus();

  return () => [...container.children].map((row, i) => {
    const text = row.querySelector('textarea').value.trim();
    const values = [...row.querySelectorAll('.nearby-choices input.input')].map(field => field.value.trim());
    const choices = values.filter(Boolean);
    if (!text || !values[0] || !values[1] || (!values[2] && values[3])) {
      throw new Error((i + 1) + '. sorunun metnini ve A’dan başlayarak en az iki seçeneği doldurun.');
    }
    if (new Set(choices).size !== choices.length) throw new Error((i + 1) + '. soruda aynı seçenek tekrar ediyor.');
    const picked = row.querySelector('.nearby-choices input[type="radio"]:checked');
    const key = picked ? Number(picked.value) : -1;
    if (key < 0 || !values[key]) {
      throw new Error((i + 1) + '. soruda doğru seçeneği işaretleyin. Öğrencinin sonucu bu seçeneğe göre hesaplanır.');
    }
    return { id: 'q' + (i + 1), text, choices, key, note: row.querySelector('.nearby-note').value.trim() };
  });
}

export function setupNearbyTeacher(readNote) {
  if (!plugin) return;
  const transfer = setup();
  const form = get('form');
  const dialog = get('dialog');
  const level = get('level');
  const readQuestions = questionEditor();
  const quiz = () => form.elements.kind.value === 'quiz';
  const custom = () => level.value === 'custom';
  let busy = false;

  const EMPTY_LEVEL = 'Bu düzeyin anlatımı henüz yok. Önce “3 Düzey Oluştur” veya “Cihazda Oluştur” ile anlatımları hazırlayın.';

  // Düzeyleri devre dışı bırakmak yerine her seçilebilir kalır; boş olanın yanına not düşülür.
  // Her yenilemede yeniden hesaplanır, böylece diyalog açıkken de güncel kalır.
  function labelLevels() {
    for (const option of level.options) {
      if (option.value === 'custom') continue;
      option.dataset.label ??= option.textContent;
      option.textContent = option.dataset.label + (readNote(option.value).material ? '' : ' (henüz yok)');
    }
  }

  function refresh() {
    labelLevels();
    get('note').hidden = quiz();
    get('quiz').hidden = !quiz();
    get('send').textContent = quiz() ? 'Soru paketini gönder' : 'Notu gönder';
    get('custom').hidden = !custom();
    get('preview').hidden = custom();
    get('preview').textContent = custom() ? '' : readNote(level.value).material || EMPTY_LEVEL;
    get('example').hidden = Boolean(get('material').value.trim());
    status('');
  }
  form.oninput = event => {
    if (event.target.name === 'kind' || event.target === level || event.target === get('material')) refresh();
    else status('');
  };
  get('example').onclick = () => {
    const sample = createPractice('2/4 + 5/7');
    if (!get('title').value.trim()) get('title').value = sample.expression;
    get('material').value = sample.levels.standard;
    refresh();
  };

  for (const trigger of document.querySelectorAll('[data-nearby-send]')) {
    trigger.hidden = false;
    trigger.onclick = () => {
      if (busy) return;
      const available = ['standard', 'basic', 'advanced'].filter(key => readNote(key).material);
      if (!available.includes(level.value) && (!custom() || !get('material').value.trim())) {
        level.value = available[0] || 'custom';
      }
      refresh();
      dialog.showModal();
      dialog.scrollTop = 0;
    };
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    const passcode = get('key').value.trim();
    if (passcode.length < 4) {
      status('En az 4 karakterlik bir ders şifresi yazın.', true);
      get('key').focus();
      return;
    }
    busy = true;
    get('fields').disabled = true;
    try {
      const lessonId = 'yerel-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
      let data;
      if (quiz()) {
        data = { lessonId, questions: readQuestions() };
      } else if (custom()) {
        data = { lessonId, level: 'standard', title: get('title').value.trim() || 'Ders notu',
          material: get('material').value.trim() };
      } else {
        data = { lessonId, level: level.value, ...readNote(level.value) };
      }
      if (!data.questions && !data.material) throw new Error('Paylaşmak istediğiniz notu yazın.');
      const encode = data.questions ? encodeQuestionPacket : encodeLevelPacket;
      const code = await encode(data, { passcode });
      if (code.length > 32768) throw new Error('Paket 32 KiB sınırını aşıyor. Materyali kısaltmayı deneyin.');
      if (!dialog.open) return;
      get('key').value = '';
      await transfer({ role: 'send', code });
      status('Gönderildi. ' + describe(code));
    } catch (error) {
      status(error.message || 'Materyal gönderilemedi.', true);
    } finally {
      get('fields').disabled = false;
      busy = false;
    }
  };
}

export function setupNearbyStudent(openPacket) {
  if (!plugin) return;
  const dialog = get('dialog');
  const form = get('unlock');
  const receive = get('receive');
  let code = null;
  let busy = false;
  const transfer = setup(() => { code = null; form.hidden = true; });
  document.getElementById('join-intro').textContent =
    'Öğretmeninin gönderdiği notu veya soruları almak için “Materyali bul”u seç. Aşağıdan sınıf ağına katılabilir veya kayıtlı derslerini açabilirsin.';
  receive.hidden = false;
  receive.onclick = async () => {
    if (busy) return;
    busy = true;
    dialog.showModal();
    try {
      const result = await transfer({ role: 'receive' });
      if (!dialog.open) return;
      status('Alındı. ' + describe(result.code));
      code = result.code;
      form.hidden = false;
      get('key').focus();
    } catch (error) {
      status(error.message || 'Materyal alınamadı.', true);
    } finally {
      busy = false;
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || !code) return;
    busy = true;
    const token = code;
    const passcode = get('key').value.trim();
    get('key').value = '';
    try {
      const packet = await decodePacket(token, { passcode });
      if (!dialog.open || code !== token) return;
      dialog.close();
      openPacket(packet, token);
    } catch (error) {
      status(error.message || 'Materyal açılamadı.', true);
      get('key').focus();
    } finally {
      busy = false;
    }
  };
}
