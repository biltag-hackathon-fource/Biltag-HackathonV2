package org.tektahta.app;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "TekTahtaTTS")
public class TekTahtaTTSPlugin extends Plugin {

    private static final Locale DEFAULT_TURKISH = Locale.forLanguageTag("tr-TR");
    private static final long INIT_TIMEOUT_SECONDS = 3;

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private CountDownLatch initLatch = new CountDownLatch(1);
    private final ConcurrentHashMap<String, PluginCall> pendingCalls = new ConcurrentHashMap<>();

    @Override
    public void load() {
        super.load();
        initEngine();
    }

    private void initEngine() {
        initLatch = new CountDownLatch(1);
        ttsReady = false;
        tts = new TextToSpeech(getContext().getApplicationContext(), status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                try {
                    tts.setLanguage(DEFAULT_TURKISH);
                } catch (Exception ignored) {
                    // Cihazda Türkçe ses paketi eksikse sistem varsayılanı kullanılır.
                }
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        // Başlangıç bildirimi JS tarafında zaten yönetiliyor.
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        PluginCall call = pendingCalls.remove(utteranceId);
                        if (call != null) {
                            JSObject result = new JSObject();
                            result.put("completed", true);
                            call.resolve(result);
                        }
                    }

                    @Override
                    public void onStop(String utteranceId, boolean interrupted) {
                        PluginCall call = pendingCalls.remove(utteranceId);
                        if (call != null) {
                            JSObject result = new JSObject();
                            result.put("stopped", true);
                            call.resolve(result);
                        }
                    }

                    @Override
                    @Deprecated
                    public void onError(String utteranceId) {
                        PluginCall call = pendingCalls.remove(utteranceId);
                        if (call != null) {
                            call.reject("TTS synthesis error");
                        }
                    }

                    @Override
                    public void onError(String utteranceId, int errorCode) {
                        PluginCall call = pendingCalls.remove(utteranceId);
                        if (call != null) {
                            call.reject("TTS synthesis error (" + errorCode + ")");
                        }
                    }
                });
                ttsReady = true;
            }
            initLatch.countDown();
        });
    }

    private boolean awaitReady() {
        if (ttsReady && tts != null) {
            return true;
        }
        try {
            initLatch.await(INIT_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        return ttsReady && tts != null;
    }

    private void resolveAllPendingAsStopped() {
        for (Map.Entry<String, PluginCall> entry : pendingCalls.entrySet()) {
            PluginCall pending = pendingCalls.remove(entry.getKey());
            if (pending != null) {
                JSObject result = new JSObject();
                result.put("stopped", true);
                pending.resolve(result);
            }
        }
    }

    private static boolean isTurkishLocale(Locale locale) {
        if (locale == null) {
            return false;
        }
        String lang = locale.getLanguage();
        return lang != null && lang.toLowerCase(Locale.ROOT).startsWith("tr");
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("Text is required");
            return;
        }

        if (!awaitReady()) {
            call.reject("TTS engine unavailable");
            return;
        }

        String langTag = call.getString("lang", "tr-TR");
        Double rateDouble = call.getDouble("rate", 1.0);
        float rate = rateDouble != null ? rateDouble.floatValue() : 1.0f;
        rate = Math.max(0.5f, Math.min(2.0f, rate));
        String voiceURI = call.getString("voiceURI", "");

        try {
            tts.stop();
            resolveAllPendingAsStopped();

            tts.setSpeechRate(rate);
            tts.setPitch(1.0f);

            boolean voiceApplied = false;
            if (voiceURI != null && !voiceURI.trim().isEmpty()) {
                Set<Voice> voices = tts.getVoices();
                if (voices != null) {
                    for (Voice voice : voices) {
                        if (voiceURI.equals(voice.getName())) {
                            int voiceResult = tts.setVoice(voice);
                            voiceApplied = (voiceResult == TextToSpeech.SUCCESS);
                            break;
                        }
                    }
                }
            }

            if (!voiceApplied) {
                Locale targetLocale = (langTag != null && !langTag.trim().isEmpty())
                    ? Locale.forLanguageTag(langTag)
                    : DEFAULT_TURKISH;
                int langResult = tts.setLanguage(targetLocale);
                if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(DEFAULT_TURKISH);
                }
            }

            String utteranceId = UUID.randomUUID().toString();
            pendingCalls.put(utteranceId, call);

            int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
            if (result != TextToSpeech.SUCCESS) {
                pendingCalls.remove(utteranceId);
                call.reject("TTS speak failed");
            }
        } catch (Exception e) {
            call.reject("TTS synthesis error", e);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {
                // Durdurma hatası sessizce yoksayılır.
            }
        }
        resolveAllPendingAsStopped();
        call.resolve();
    }

    @PluginMethod
    public void getVoices(PluginCall call) {
        JSArray voiceArray = new JSArray();
        if (awaitReady()) {
            try {
                Set<Voice> rawVoices = tts.getVoices();
                if (rawVoices != null) {
                    List<Voice> sorted = new ArrayList<>(rawVoices);
                    sorted.sort((a, b) -> {
                        boolean aTr = isTurkishLocale(a.getLocale());
                        boolean bTr = isTurkishLocale(b.getLocale());
                        if (aTr != bTr) {
                            return aTr ? -1 : 1;
                        }
                        return String.valueOf(a.getName()).compareToIgnoreCase(String.valueOf(b.getName()));
                    });

                    for (Voice voice : sorted) {
                        Locale locale = voice.getLocale();
                        JSObject item = new JSObject();
                        item.put("voiceURI", voice.getName());
                        item.put("name", voice.getName());
                        item.put("lang", locale != null ? locale.toLanguageTag() : "");
                        voiceArray.put(item);
                    }
                }
            } catch (Exception ignored) {
                // Boş liste döndürülür.
            }
        }

        JSObject response = new JSObject();
        response.put("voices", voiceArray);
        call.resolve(response);
    }

    @Override
    protected void handleOnDestroy() {
        resolveAllPendingAsStopped();
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
                // Kapatma hatası yoksayılır.
            }
            tts = null;
        }
        ttsReady = false;
        super.handleOnDestroy();
    }
}
