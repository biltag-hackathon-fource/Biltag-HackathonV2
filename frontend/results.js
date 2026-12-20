// Çevrimdışı çözülen soruların sonuçları ve yanlışlardan üretilen Bilgi Kartları.
// Her ikisi de yalnızca bu cihazda tutulur; sonuçlar bağlantı gelince öğretmen sunucusuna gider.
const OUTBOX_KEY = 'tek_tahta_sonuc_kuyrugu_v1';
const CARDS_KEY = 'tek_tahta_bilgi_kartlari_v1';
const MAX_OUTBOX = 100;
const MAX_CARDS = 200;

let memory = { [OUTBOX_KEY]: [], [CARDS_KEY]: [] };
let flushing = null;

function read(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(parsed)) memory[key] = parsed;
  } catch {
    // Depolama kapalıysa bellekteki kopya kullanılır.
  }
  return [...memory[key]];
}

function write(key, items) {
  memory[key] = items;
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Kota dolu veya depolama kapalı: bu oturum boyunca bellekte kalır.
  }
}

export function newClientId() {
  return [...crypto.getRandomValues(new Uint8Array(12))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function queueResult(result) {
  write(OUTBOX_KEY, [...read(OUTBOX_KEY), result].slice(-MAX_OUTBOX));
}

export function pendingResultCount() {
  return read(OUTBOX_KEY).length;
}

// Bekleyen sonuçları sırayla gönderir. Ağ hatasında durur, kalanlar kuyrukta kalır.
// Sunucu "geçersiz" derse o kayıt atılır; yoksa her açılışta yeniden denenirdi.
// Dönüş: { sent, pending }.
export function flushResults(send) {
  flushing ??= (async () => {
    let sent = 0;
    for (const item of read(OUTBOX_KEY)) {
      try {
        await send(item);
        sent += 1;
      } catch (error) {
        if (error?.code !== 'invalid_result') break;
      }
      write(OUTBOX_KEY, read(OUTBOX_KEY).filter(entry => entry.clientId !== item.clientId));
    }
    return { sent, pending: pendingResultCount() };
  })().finally(() => { flushing = null; });
  return flushing;
}

function cardId({ question, correct }) {
  return `${question}\u0000${correct}`;
}

// Aynı soru tekrar yanlış yapılırsa yeni kart açılmaz; sayacı artar.
export function addCards(entries) {
  const cards = read(CARDS_KEY);
  for (const entry of entries) {
    const id = cardId(entry);
    const existing = cards.find(card => card.id === id);
    if (existing) {
      existing.missed += 1;
      existing.chosen = entry.chosen;
      existing.note = entry.note || existing.note;
      existing.savedAt = new Date().toISOString();
    } else {
      cards.unshift({ id, ...entry, missed: 1, savedAt: new Date().toISOString() });
    }
  }
  write(CARDS_KEY, cards.slice(0, MAX_CARDS));
}

export function listCards() {
  return read(CARDS_KEY);
}

export function removeCard(id) {
  write(CARDS_KEY, read(CARDS_KEY).filter(card => card.id !== id));
}
