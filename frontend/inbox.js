// Öğretmen ekranı: öğrencilerin çevrimdışı çözdüğü soruların sonuçları.
import { getApiBaseUrl, isNativeMobile, listIncomingResults } from './api.js';

const REFRESH_MS = 20000;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function when(iso) {
  try {
    return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
  } catch {
    return '';
  }
}

function render(list, results) {
  list.replaceChildren(...results.map(result => {
    const item = node('li', 'inbox-item');
    item.append(
      node('strong', '', `${result.name} (${result.studentNo}) · ${result.score} / ${result.total}`),
      node('span', 'muted', ` · ${when(result.completedAt)}`)
    );
    if (result.wrong.length) {
      const details = node('details');
      details.append(node('summary', '', `${result.wrong.length} yanlış soru`));
      const wrong = node('ul');
      for (const miss of result.wrong) {
        wrong.append(node('li', '',
          `${miss.question} — Seçtiği: ${miss.chosen || '—'} · Doğrusu: ${miss.correct || '—'}`));
      }
      details.append(wrong);
      item.append(details);
    }
    return item;
  }));
}

export function setupResultInbox() {
  const list = document.getElementById('inbox-list');
  const status = document.getElementById('inbox-status');
  const refresh = document.getElementById('inbox-refresh');
  if (!list || !status || !refresh) return;

  let timer = null;
  let loading = false;

  async function load() {
    if (loading) return;
    // Sunucu adresi yokken veya çevrimdışıyken sunucuyu yoklamayız; bu bir hata değil, normal çalışma biçimi.
    if (navigator.onLine === false || (isNativeMobile() && !getApiBaseUrl())) {
      status.textContent = 'Sunucuya bağlı değilsiniz. Öğrenci sonuçları sunucuya ulaşınca burada görünür.';
      return;
    }
    loading = true;
    try {
      const results = await listIncomingResults();
      render(list, results);
      status.textContent = results.length
        ? `${results.length} sonuç alındı.`
        : 'Henüz sonuç gelmedi. Öğrencinin cihazı bağlantı bulunca gönderecek.';
    } catch (error) {
      status.textContent = error?.code === 'network_error'
        ? 'Sunucuya ulaşılamıyor. Sunucu adresini ve aynı ağda olduğunuzu kontrol edin.'
        : 'Sonuçlar alınamadı (' + (error?.code ?? 'bilinmeyen hata') + ').';
    } finally {
      loading = false;
    }
  }

  refresh.addEventListener('click', load);
  window.addEventListener('online', load);
  document.addEventListener('visibilitychange', () => {
    clearInterval(timer);
    if (!document.hidden) {
      void load();
      timer = setInterval(load, REFRESH_MS);
    }
  });
  void load();
  timer = setInterval(load, REFRESH_MS);
}
