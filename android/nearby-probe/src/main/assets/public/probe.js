import { createPractice } from './fractions.js';
import { encodeLevelPacket, inspectPacket, decodePacket } from './packet.js';

const plugin = window.Capacitor?.Plugins?.NearbyProbe;
const get = id => document.getElementById(id);
const sample = createPractice('2/4 + 5/7');
let received = null;

function status(message, state = '') {
  get('status').textContent = message;
  get('status').dataset.state = state;
}

function describe(code) {
  const info = inspectPacket(code);
  if (info.format !== 'TT1E' || info.level !== 'standard') throw new Error('Şifreli Standart ders bekleniyordu.');
  get('details').textContent = 'TT1E-S · ' + info.length + ' bayt · Kontrol değeri ' + info.checksum;
  get('details').hidden = false;
}

function reset() {
  received = null;
  for (const id of ['details', 'lesson', 'unlock', 'cancel', 'reset']) get(id).hidden = true;
  for (const id of ['details', 'lesson']) get(id).textContent = '';
  get('key').value = get('pass').value = '';
  get('roles').hidden = false;
  status('Her telefonda bir rol seçin. İki ekranda aynı eşleştirme numarasını görürseniz onaylayın.');
}

async function start(role) {
  const passcode = get('key').value.trim();
  if (role === 'send' && passcode.length < 4) {
    status('Önce en az 4 karakterlik bir ders şifresi yazın.', 'error');
    get('key').focus();
    return;
  }
  get('key').value = '';
  get('roles').hidden = true;
  status('İzinler ve uçak modu kontrol ediliyor…');
  try {
    const request = { role };
    if (role === 'send') {
      request.code = await encodeLevelPacket({
        lessonId: 'nearby-probe', title: sample.expression,
        level: 'standard', material: sample.levels.standard
      }, { passcode });
      describe(request.code);
    }
    get('cancel').hidden = false;
    const result = await plugin.start(request);
    if (role === 'receive') {
      describe(result.code);
      received = result.code;
      get('unlock').hidden = false;
      status('Şifreli ders alındı. İki ekrandaki kontrol değerini karşılaştırın.');
    } else {
      status('Bir kod gönderildi. Öğrenci telefonunda dersin açıldığını kontrol edin.', 'done');
    }
  } catch (e) {
    status(e.message || 'Aktarım başarısız.', 'error');
  } finally {
    get('cancel').hidden = true;
    get('reset').hidden = false;
  }
}

get('unlock').onsubmit = async event => {
  event.preventDefault();
  get('open').disabled = get('reset').disabled = true;
  const passcode = get('pass').value;
  get('pass').value = '';
  try {
    const packet = await decodePacket(received, { passcode });
    if (packet.lessonId !== 'nearby-probe' || packet.title !== sample.expression ||
        packet.material !== sample.levels.standard) throw new Error('Ders içeriği denemeyle eşleşmiyor.');
    get('lesson').textContent = packet.material;
    get('lesson').hidden = false;
    get('unlock').hidden = true;
    received = null;
    status('Ders açıldı. İşlem ve anlatım doğrulandı.', 'done');
  } catch (e) {
    status(e.message || 'Ders açılamadı.', 'error');
  } finally {
    get('open').disabled = get('reset').disabled = false;
  }
};

get('send').onclick = () => start('send');
get('receive').onclick = () => start('receive');
get('reset').onclick = reset;
get('cancel').onclick = () => plugin.cancel();
if (plugin && window.crypto?.subtle) {
  plugin.addListener('progress', e => {
    if (!get('cancel').hidden) status(e.message);
  });
  reset();
} else {
  status('Nearby veya şifreleme başlatılamadı. Deneme APK’sını Android’de açın.', 'error');
}
