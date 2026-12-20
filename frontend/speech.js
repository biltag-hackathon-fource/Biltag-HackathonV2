export function verbalizeMathTurkish(text) {
  return String(text ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\s][^*]*?)\*(?=\s|[.,!?;:]|$)/g, '$1$2')
    .replace(/(\d+)\s*\/\s*(\d+)/g, '$1 bölü $2')
    .replace(/\+/g, ' artı ')
    .replace(/=/g, ' eşittir ')
    .replace(/[×·]/g, ' çarpı ')
    .replace(/(\d)\s*\*\s*(?=\d)/g, '$1 çarpı ')
    .replace(/÷/g, ' bölü ')
    .replace(/(\d)\s*[-−–]\s*(?=\d)/g, '$1 eksi ')
    .replace(/−/g, ' eksi ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getNativeTtsPlugin() {
  if (!globalThis.Capacitor?.isNativePlatform?.()) {
    return null;
  }

  const plugin = globalThis.Capacitor?.Plugins?.TekTahtaTTS;
  return plugin && typeof plugin.speak === 'function' ? plugin : null;
}

export function isSpeechSupported() {
  if (getNativeTtsPlugin()) {
    return true;
  }

  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window &&
    Boolean(window.speechSynthesis) &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

function isTurkishVoice(voice) {
  return /^tr(?:[-_]|$)/i.test(String(voice?.lang ?? ''));
}

function getBrowserVoices() {
  if (!isSpeechSupported()) return [];

  try {
    return Array.from(window.speechSynthesis.getVoices() ?? []).sort(
      (a, b) => Number(isTurkishVoice(b)) - Number(isTurkishVoice(a))
    );
  } catch {
    return [];
  }
}

export function listTurkishVoices() {
  const voices = getBrowserVoices();
  const turkish = voices.filter(isTurkishVoice);
  const selected = turkish.length > 0 ? turkish : voices;

  return selected.map(({ voiceURI, name, lang }) => ({
    voiceURI,
    name,
    lang
  }));
}

const MAX_CHUNK_LENGTH = 220;

function splitSpeechText(text) {
  const normalized = verbalizeMathTurkish(text);
  if (!normalized) return [];

  const chunks = [];
  let remaining = normalized;

  while (remaining.length > MAX_CHUNK_LENGTH) {
    const candidate = remaining.slice(0, MAX_CHUNK_LENGTH);
    let cut = 0;

    for (const match of candidate.matchAll(/[.!?…]+[”"')\]]*(?=\s|$)/gu)) {
      const end = match.index + match[0].length;

      if (end < MAX_CHUNK_LENGTH || /\s/.test(remaining[end] ?? '')) {
        cut = end;
      }
    }

    if (!cut) {
      for (const match of candidate.matchAll(/[,;:](?=\s)/gu)) {
        cut = match.index + match[0].length;
      }
    }

    if (!cut) {
      cut = candidate.lastIndexOf(' ');
    }

    if (cut <= 0) {
      cut = MAX_CHUNK_LENGTH;

      if (/[\uD800-\uDBFF]/.test(remaining[cut - 1])) {
        cut -= 1;
      }
    }

    const chunk = remaining.slice(0, cut).trim();
    if (chunk) chunks.push(chunk);

    remaining = remaining.slice(cut).trimStart();
  }

  if (remaining) chunks.push(remaining);

  return chunks;
}

function readableText(value) {
  if (value == null) return '';

  if (Array.isArray(value)) {
    return value.map(readableText).filter(Boolean).join(' ');
  }

  if (typeof value === 'object') {
    return readableText(value.text ?? value.content ?? value.label ?? '');
  }

  return String(value).trim();
}

function sentence(value) {
  const text = readableText(value);
  if (!text) return '';

  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

function lessonText(title, levelLabel, material) {
  const level = readableText(levelLabel);

  return [
    sentence(title),
    level ? sentence(`Düzey: ${level}`) : '',
    sentence(material)
  ].filter(Boolean).join(' ');
}

function choiceLetter(index) {
  let value = index + 1;
  let label = '';

  while (value > 0) {
    value -= 1;
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26);
  }

  return label;
}

function questionText(question, index = 0, selectedIndex) {
  if (!question) return '';

  const number = Number.isInteger(index) && index >= 0 ? index + 1 : 1;
  const prompt = readableText(question.text ?? question.question ?? question);
  const choices = Array.isArray(question.choices)
    ? question.choices
    : Array.isArray(question.options)
      ? question.options
      : [];

  const parts = [
    sentence(`Soru ${number}: ${prompt}`)
  ];

  choices.forEach((choice, choiceIndex) => {
    parts.push(
      sentence(`Seçenek ${choiceLetter(choiceIndex)}: ${readableText(choice)}`)
    );
  });

  const selected = typeof selectedIndex === 'string' && /^\d+$/.test(selectedIndex)
    ? Number(selectedIndex)
    : selectedIndex;

  if (
    Number.isInteger(selected) &&
    selected >= 0 &&
    selected < choices.length
  ) {
    parts.push(
      sentence(
        `Şu an seçili yanıt: Seçenek ${choiceLetter(selected)}: ${readableText(choices[selected])}`
      )
    );
  }

  return parts.filter(Boolean).join(' ');
}

function getSelectedIndex(selectedMap, question, index) {
  if (selectedMap == null) return undefined;

  if (Array.isArray(selectedMap)) {
    return selectedMap[index];
  }

  const id = question?.id;
  const keys = id == null
    ? [index, String(index)]
    : [id, String(id)];

  if (selectedMap instanceof Map) {
    for (const key of keys) {
      if (selectedMap.has(key)) return selectedMap.get(key);
    }

    return undefined;
  }

  if (typeof selectedMap === 'object') {
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(selectedMap, key)) {
        return selectedMap[key];
      }
    }
  }

  return undefined;
}

function questionsText(questions, selectedMap) {
  if (!Array.isArray(questions)) return '';

  return questions
    .map((question, index) =>
      questionText(
        question,
        index,
        getSelectedIndex(selectedMap, question, index)
      )
    )
    .filter(Boolean)
    .join(' ');
}

function resultText(result) {
  if (!result || typeof result !== 'object') return '';

  const score = Number(result.score);
  const total = Number(result.total);
  const support = readableText(result.support?.text);
  const parts = [];

  if (Number.isFinite(score) && Number.isFinite(total)) {
    parts.push(`${total} sorudan ${score} doğru.`);
  }

  if (support) {
    parts.push(sentence(support));
  } else if (score === total && total > 0) {
    parts.push(
      total === 3
        ? 'Tebrikler, üç sorunun tamamını doğru yanıtladın.'
        : `Tebrikler, ${total} sorunun tamamını doğru yanıtladın.`
    );
  }

  return parts.join(' ');
}

export function createSpeechController({
  onStateChange,
  provider = 'browser',
  audioEndpoint = null
} = {}) {
  const browserWindow = typeof window !== 'undefined' ? window : null;
  const useBrowser = provider === 'browser';
  const nativeTts = useBrowser ? getNativeTtsPlugin() : null;
  const synthesis = useBrowser && !nativeTts &&
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window &&
    Boolean(window.speechSynthesis) &&
    typeof window.SpeechSynthesisUtterance === 'function'
    ? browserWindow.speechSynthesis
    : null;

  function resolveAudioEndpoint() {
    if (!browserWindow || !audioEndpoint) return null;

    try {
      const url = new URL(audioEndpoint, browserWindow.location.href);

      if (
        url.origin !== browserWindow.location.origin ||
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password
      ) {
        return null;
      }

      return url.href;
    } catch {
      return null;
    }
  }

  const proxyEndpoint = useBrowser ? null : resolveAudioEndpoint();

  const supported = useBrowser
    ? Boolean(nativeTts || synthesis)
    : Boolean(
        proxyEndpoint &&
        typeof browserWindow?.fetch === 'function' &&
        typeof browserWindow?.Audio === 'function' &&
        typeof browserWindow?.AbortController === 'function' &&
        typeof browserWindow?.URL?.createObjectURL === 'function' &&
        typeof browserWindow?.URL?.revokeObjectURL === 'function'
      );

  const unsupportedMessage = useBrowser
    ? 'Bu tarayıcı sesli okumayı desteklemiyor.'
    : 'Sesli okuma hizmeti kullanılamıyor.';

  let state = {
    status: supported ? 'idle' : 'unsupported',
    activeLabel: '',
    rate: 1,
    voiceURI: '',
    message: supported ? 'Sesli okuma hazır.' : unsupportedMessage
  };

  let generation = 0;
  let chunks = [];
  let chunkIndex = 0;
  let currentUtterance = null;
  let currentAudio = null;
  let currentObjectURL = null;
  let currentRequest = null;
  let nextTimer = null;
  let ownsSynthesis = false;
  let nativeSpeaking = false;
  let destroyed = false;

  const voiceSubscriptions = new Set();

  function getState() {
    return { ...state };
  }

  function notify() {
    if (typeof onStateChange === 'function') {
      onStateChange(getState());
    }
  }

  function updateState(patch) {
    state = { ...state, ...patch };
    notify();
  }

  function isCurrent(token) {
    return !destroyed && token === generation;
  }

  function clearNextTimer() {
    if (nextTimer !== null) {
      clearTimeout(nextTimer);
      nextTimer = null;
    }
  }

  function releaseAudio() {
    if (currentAudio) {
      const audio = currentAudio;
      currentAudio = null;

      audio.onended = null;
      audio.onerror = null;
      audio.onplaying = null;

      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // Oynatıcı zaten kapatılmış olabilir.
      }
    }

    if (currentObjectURL) {
      browserWindow.URL.revokeObjectURL(currentObjectURL);
      currentObjectURL = null;
    }
  }

  function cancelPlayback() {
    generation += 1;
    clearNextTimer();

    if (currentRequest) {
      currentRequest.abort();
      currentRequest = null;
    }

    releaseAudio();

    if (currentUtterance) {
      currentUtterance.onstart = null;
      currentUtterance.onend = null;
      currentUtterance.onerror = null;
      currentUtterance.onpause = null;
      currentUtterance.onresume = null;
      currentUtterance = null;
    }

    if (nativeTts) {
      nativeSpeaking = false;
      Promise.resolve(nativeTts.stop?.()).catch(() => {});
    }

    if (synthesis && ownsSynthesis) {
      ownsSynthesis = false;

      try {
        synthesis.cancel();

        if (synthesis.paused) {
          synthesis.resume();
        }
      } catch {
        // Tarayıcı sayfa kapanırken ses motorunu sonlandırmış olabilir.
      }
    }

    chunks = [];
    chunkIndex = 0;
  }

  function fail(token, message) {
    if (!isCurrent(token)) return;

    cancelPlayback();

    updateState({
      status: 'error',
      activeLabel: '',
      message
    });
  }

  function finish(token) {
    if (!isCurrent(token)) return;

    clearNextTimer();
    releaseAudio();

    currentUtterance = null;
    currentRequest = null;
    ownsSynthesis = false;
    chunks = [];
    chunkIndex = 0;

    updateState({
      status: 'idle',
      activeLabel: '',
      message: 'Sesli okuma tamamlandı.'
    });
  }

  function advance(token) {
    if (!isCurrent(token)) return;

    chunkIndex += 1;

    if (chunkIndex >= chunks.length) {
      finish(token);
      return;
    }

    if (state.status === 'paused') return;

    clearNextTimer();

    nextTimer = setTimeout(() => {
      nextTimer = null;

      if (isCurrent(token) && state.status === 'speaking') {
        playCurrentChunk(token);
      }
    }, 0);
  }

  function chooseVoice() {
    const voices = getBrowserVoices();

    if (state.voiceURI) {
      const selected = voices.find(
        voice => voice.voiceURI === state.voiceURI
      );

      if (selected) return selected;
    }

    return voices.find(isTurkishVoice) ?? null;
  }

  function playBrowserChunk(token) {
    if (!isCurrent(token) || !synthesis || state.status !== 'speaking') {
      return;
    }

    try {
      const utterance = new browserWindow.SpeechSynthesisUtterance(
        chunks[chunkIndex]
      );

      const voice = chooseVoice();

      utterance.lang = 'tr-TR';
      utterance.rate = state.rate;
      utterance.pitch = 1;
      utterance.volume = 1;

      if (voice) {
        utterance.voice = voice;

        if (isTurkishVoice(voice)) {
          utterance.lang = voice.lang || 'tr-TR';
        }
      }

      currentUtterance = utterance;
      ownsSynthesis = true;

      utterance.onend = () => {
        if (!isCurrent(token) || currentUtterance !== utterance) return;

        currentUtterance = null;
        advance(token);
      };

      utterance.onerror = event => {
        if (!isCurrent(token) || currentUtterance !== utterance) return;

        if (event.error === 'canceled' || event.error === 'interrupted') {
          stop();
          return;
        }

        const messages = {
          'not-allowed': 'Sesli okumayı başlatmak için Dinle düğmesine basın.',
          'language-unavailable': 'Türkçe ses desteği bulunamadı.',
          'voice-unavailable': 'Seçilen ses kullanılamıyor.',
          'audio-busy': 'Ses çıkışı şu anda meşgul.',
          'audio-hardware': 'Ses çıkışına erişilemiyor.',
          network: 'Sesli okuma için ağ bağlantısı kurulamadı.',
          'synthesis-unavailable': 'Sesli okuma hizmeti kullanılamıyor.',
          'synthesis-failed': 'Metin seslendirilemedi.'
        };

        fail(
          token,
          messages[event.error] ?? 'Sesli okuma sırasında bir hata oluştu.'
        );
      };

      if (synthesis.paused) {
        synthesis.resume();
      }

      synthesis.speak(utterance);
    } catch {
      fail(token, 'Sesli okuma başlatılamadı.');
    }
  }

  async function startAudio(audio, token) {
    if (
      !isCurrent(token) ||
      currentAudio !== audio ||
      state.status !== 'speaking'
    ) {
      return;
    }

    try {
      audio.playbackRate = state.rate;
      await audio.play();
    } catch (error) {
      if (
        !isCurrent(token) ||
        currentAudio !== audio ||
        state.status === 'paused'
      ) {
        return;
      }

      fail(
        token,
        error?.name === 'NotAllowedError'
          ? 'Sesli okumayı başlatmak için Dinle düğmesine basın.'
          : 'Ses dosyası oynatılamadı.'
      );
    }
  }

  async function playProxyChunk(token) {
    if (!isCurrent(token) || state.status !== 'speaking') return;

    const request = new browserWindow.AbortController();
    currentRequest = request;

    try {
      // Aynı kaynaktaki backend proxy, sağlayıcı kimlik doğrulamasını yönetir.
      // POST /api/tts → ham ses verisi (örneğin audio/mpeg).
      const response = await browserWindow.fetch(proxyEndpoint, {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'audio/*'
        },
        body: JSON.stringify({
          text: chunks[chunkIndex],
          language: 'tr-TR',
          ...(state.voiceURI ? { voiceURI: state.voiceURI } : {})
        }),
        signal: request.signal
      });

      if (!isCurrent(token) || currentRequest !== request) return;

      if (!response.ok) {
        throw new Error('Ses hizmeti isteği başarısız oldu.');
      }

      const blob = await response.blob();

      if (!isCurrent(token) || currentRequest !== request) return;

      if (
        !blob.size ||
        (blob.type &&
          !blob.type.startsWith('audio/') &&
          blob.type !== 'application/octet-stream')
      ) {
        throw new Error('Geçersiz ses dosyası.');
      }

      currentRequest = null;
      currentObjectURL = browserWindow.URL.createObjectURL(blob);

      const audio = new browserWindow.Audio();
      currentAudio = audio;

      audio.preload = 'auto';
      audio.playbackRate = state.rate;

      audio.onended = () => {
        if (!isCurrent(token) || currentAudio !== audio) return;

        releaseAudio();
        advance(token);
      };

      audio.onerror = () => {
        if (!isCurrent(token) || currentAudio !== audio) return;

        fail(token, 'Ses dosyası yüklenemedi.');
      };

      audio.src = currentObjectURL;

      if (state.status === 'speaking') {
        await startAudio(audio, token);
      }
    } catch (error) {
      if (!isCurrent(token) || request.signal.aborted) return;

      fail(
        token,
        error?.name === 'AbortError'
          ? 'Ses isteği iptal edildi.'
          : 'Sesli okuma hizmetine erişilemedi.'
      );
    } finally {
      if (currentRequest === request) {
        currentRequest = null;
      }
    }
  }

  async function playNativeChunk(token) {
    if (!isCurrent(token) || !nativeTts || state.status !== 'speaking') {
      return;
    }

    nativeSpeaking = true;

    try {
      const result = await nativeTts.speak({
        text: chunks[chunkIndex],
        lang: 'tr-TR',
        rate: state.rate,
        ...(state.voiceURI ? { voiceURI: state.voiceURI } : {})
      });

      if (!isCurrent(token) || state.status !== 'speaking' || result?.stopped) {
        return;
      }

      nativeSpeaking = false;
      advance(token);
    } catch {
      if (!isCurrent(token) || state.status !== 'speaking') {
        return;
      }

      fail(token, 'Metin seslendirilemedi.');
    } finally {
      if (isCurrent(token)) {
        nativeSpeaking = false;
      }
    }
  }

  function playCurrentChunk(token) {
    if (
      !isCurrent(token) ||
      state.status !== 'speaking' ||
      nativeSpeaking ||
      currentUtterance ||
      currentAudio ||
      currentRequest
    ) {
      return;
    }

    if (chunkIndex >= chunks.length) {
      finish(token);
      return;
    }

    if (nativeTts) {
      void playNativeChunk(token);
    } else if (useBrowser) {
      playBrowserChunk(token);
    } else {
      void playProxyChunk(token);
    }
  }

  function speak(text, { label = 'Sesli okuma' } = {}) {
    if (destroyed) return false;

    cancelPlayback();

    if (!supported) {
      updateState({
        status: 'unsupported',
        activeLabel: '',
        message: unsupportedMessage
      });

      return false;
    }

    chunks = splitSpeechText(text);

    if (!chunks.length) {
      updateState({
        status: 'idle',
        activeLabel: '',
        message: 'Okunacak metin bulunamadı.'
      });

      return false;
    }

    chunkIndex = 0;

    const token = generation;
    const activeLabel = readableText(label) || 'Sesli okuma';

    updateState({
      status: 'speaking',
      activeLabel,
      message: `${activeLabel} okunuyor.`
    });

    playCurrentChunk(token);

    return isCurrent(token) && state.status !== 'error';
  }

  function speakLessonMaterial(title, levelLabel, material) {
    return speak(lessonText(title, levelLabel, material), {
      label: 'Ders anlatımı'
    });
  }

  function speakQuestion(question, index = 0, selectedIndex) {
    const number = Number.isInteger(index) && index >= 0 ? index + 1 : 1;

    return speak(questionText(question, index, selectedIndex), {
      label: `Soru ${number}`
    });
  }

  function speakAllQuestions(questions, selectedMap) {
    return speak(questionsText(questions, selectedMap), {
      label: 'Sorular'
    });
  }

  function speakFullLesson({
    title,
    levelLabel,
    material,
    questions,
    selectedMap
  } = {}) {
    const narration = lessonText(title, levelLabel, material);
    const questionNarration = questionsText(questions, selectedMap);

    return speak(
      [
        narration,
        questionNarration ? 'Sorular.' : '',
        questionNarration
      ].filter(Boolean).join(' '),
      { label: 'Tüm ders' }
    );
  }

  function speakResult(result) {
    return speak(resultText(result), {
      label: 'Sonuç'
    });
  }

  function pause() {
    if (destroyed || state.status !== 'speaking') return false;

    const token = generation;
    clearNextTimer();

    try {
      if (nativeTts) {
        nativeSpeaking = false;
        Promise.resolve(nativeTts.stop?.()).catch(() => {});
      } else if (useBrowser && currentUtterance) {
        synthesis.pause();
      } else if (currentAudio) {
        currentAudio.pause();
      }

      if (!isCurrent(token) || state.status !== 'speaking') return false;

      updateState({
        status: 'paused',
        message: 'Sesli okuma duraklatıldı.'
      });

      return true;
    } catch {
      fail(token, 'Sesli okuma duraklatılamadı.');
      return false;
    }
  }

  function resume() {
    if (destroyed || state.status !== 'paused') return false;

    const token = generation;

    updateState({
      status: 'speaking',
      message: `${state.activeLabel || 'Sesli okuma'} devam ediyor.`
    });

    if (!isCurrent(token) || state.status !== 'speaking') return false;

    try {
      if (nativeTts) {
        playCurrentChunk(token);
      } else if (useBrowser && currentUtterance) {
        synthesis.resume();
      } else if (currentAudio) {
        void startAudio(currentAudio, token);
      } else if (!currentRequest) {
        playCurrentChunk(token);
      }

      return true;
    } catch {
      fail(token, 'Sesli okumaya devam edilemedi.');
      return false;
    }
  }

  function togglePause() {
    if (state.status === 'paused') return resume();
    if (state.status === 'speaking') return pause();

    return false;
  }

  function stop() {
    if (destroyed) return;

    cancelPlayback();

    updateState({
      status: supported ? 'idle' : 'unsupported',
      activeLabel: '',
      message: supported ? 'Sesli okuma durduruldu.' : unsupportedMessage
    });
  }

  function restartCurrentChunk() {
    if (
      destroyed ||
      !chunks.length ||
      !['speaking', 'paused'].includes(state.status)
    ) {
      return;
    }

    const remaining = chunks.slice(chunkIndex);
    const wasPaused = state.status === 'paused';

    cancelPlayback();

    chunks = remaining;
    chunkIndex = 0;

    if (!wasPaused) {
      playCurrentChunk(generation);
    }
  }

  function setRate(rate) {
    if (destroyed) return state.rate;

    const value = Number(rate);

    if (!Number.isFinite(value) || value <= 0) {
      return state.rate;
    }

    const nextRate = Math.min(2, Math.max(0.5, value));

    if (nextRate === state.rate) return state.rate;

    state = { ...state, rate: nextRate };

    if (useBrowser) {
      restartCurrentChunk();
    } else if (currentAudio) {
      try {
        currentAudio.playbackRate = nextRate;
      } catch {
        restartCurrentChunk();
      }
    }

    notify();

    return state.rate;
  }

  function setVoice(voiceURI) {
    if (destroyed) return state.voiceURI;

    const nextURI = String(voiceURI ?? '').trim();

    if (nextURI === state.voiceURI) return state.voiceURI;

    state = { ...state, voiceURI: nextURI };

    restartCurrentChunk();
    notify();

    return state.voiceURI;
  }

  function subscribeVoices(callback) {
    if (destroyed || typeof callback !== 'function') {
      return () => {};
    }

    let subscribed = true;

    const handleVoicesChanged = () => {
      if (subscribed && !destroyed) {
        callback(useBrowser ? listTurkishVoices() : []);
      }
    };

    if (synthesis && typeof synthesis.addEventListener === 'function') {
      synthesis.addEventListener('voiceschanged', handleVoicesChanged);
    }

    function unsubscribe() {
      if (!subscribed) return;

      subscribed = false;

      if (synthesis && typeof synthesis.removeEventListener === 'function') {
        synthesis.removeEventListener('voiceschanged', handleVoicesChanged);
      }

      voiceSubscriptions.delete(unsubscribe);
    }

    voiceSubscriptions.add(unsubscribe);
    if (nativeTts && typeof nativeTts.getVoices === 'function') {
      Promise.resolve(nativeTts.getVoices())
        .then(result => {
          if (!subscribed || destroyed) return;
          const allVoices = Array.isArray(result?.voices) ? result.voices : [];
          const turkish = allVoices.filter(isTurkishVoice);
          const selected = turkish.length > 0 ? turkish : allVoices;
          callback(selected.map(({ voiceURI, name, lang }) => ({
            voiceURI,
            name,
            lang
          })));
        })
        .catch(() => {
          if (subscribed && !destroyed) callback([]);
        });
    } else {
      handleVoicesChanged();
    }

    return unsubscribe;
  }

  function handlePageExit() {
    if (!destroyed) stop();
  }

  function destroy() {
    if (destroyed) return;

    cancelPlayback();
    destroyed = true;

    for (const unsubscribe of [...voiceSubscriptions]) {
      unsubscribe();
    }

    if (typeof browserWindow?.removeEventListener === 'function') {
      browserWindow.removeEventListener('pagehide', handlePageExit);
      browserWindow.removeEventListener('beforeunload', handlePageExit);
    }

    state = {
      ...state,
      status: supported ? 'idle' : 'unsupported',
      activeLabel: '',
      message: supported ? 'Sesli okuma durduruldu.' : unsupportedMessage
    };
  }

  if (typeof browserWindow?.addEventListener === 'function') {
    browserWindow.addEventListener('pagehide', handlePageExit);
    browserWindow.addEventListener('beforeunload', handlePageExit);
  }

  notify();

  return {
    speak,
    speakLessonMaterial,
    speakQuestion,
    speakAllQuestions,
    speakFullLesson,
    speakResult,
    pause,
    resume,
    togglePause,
    stop,
    setRate,
    setVoice,
    getState,
    subscribeVoices,
    destroy
  };
}
