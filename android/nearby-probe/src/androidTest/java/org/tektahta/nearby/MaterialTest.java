package org.tektahta.nearby;

import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

// Gerçek WebView + packet.js + OneCode. İki telefon arasındaki radyo bağlantısı testte yok.
@RunWith(AndroidJUnit4.class)
public class MaterialTest {
    private ActivityScenario<ProbeActivity> screen;

    private String evaluate(String script) throws Exception {
        var result = new CompletableFuture<String>();
        screen.onActivity(activity -> activity.getBridge().getWebView()
            .evaluateJavascript(script, result::complete));
        return result.get(8, TimeUnit.SECONDS);
    }

    private void waitFor(String expression) throws Exception {
        long end = SystemClock.elapsedRealtime() + 18000;
        do {
            if ("true".equals(evaluate(expression))) return;
            SystemClock.sleep(100);
        } while (SystemClock.elapsedRealtime() < end);
        fail(expression + " / " + evaluate("document.getElementById('status')?.textContent"));
    }

    private void roundTrip(String prefix) throws Exception {
        evaluate("el('key').value='demo'; el('send').click()");
        waitFor("!el('reset').hidden && window.sent != null");
        String code = new JSONArray("[" + evaluate("window.sent") + "]").getString(0);
        assertTrue(code.startsWith(prefix));
        String delivered = OneCode.decode(OneCode.encode(code));
        evaluate("window.inbox=" + JSONObject.quote(delivered)
            + "; el('reset').click(); el('student').click(); el('receive').click()");
        waitFor("!el('unlock').hidden");
        evaluate("el('pass').value='hata'; el('open').click()");
        waitFor("!el('open').disabled && el('status').dataset.state === 'error'");
        assertEquals("true", evaluate("el('lesson').hidden"));
        evaluate("el('pass').value='demo'; el('open').click()");
        waitFor("!el('lesson').hidden");
    }

    @Test public void sendNoteAndQuestions() throws Exception {
        try (var scenario = ActivityScenario.launch(ProbeActivity.class)) {
            screen = scenario;
            waitFor("document.getElementById('roles')?.hidden === false");
            evaluate("""
                window.el = id => document.getElementById(id);
                window.Capacitor.Plugins.TekTahtaNearby.start = async request => {
                    if (request.role === 'receive') return {code: window.inbox};
                    if (Object.keys(request).sort().join() !== 'code,role') throw Error('Fazladan alan');
                    window.sent = request.code;
                    return {};
                };
                el('subject').value = 'Bitkiler';
                el('material').value = 'Kökler su alır.\\n<b>Yapraklar</b>';
                """);
            roundTrip("TT1E-S-");
            assertEquals("true", evaluate("""
                el('lesson').querySelector('h2').textContent === 'Bitkiler' &&
                el('lesson').querySelector('p').textContent === 'Kökler su alır.\\n<b>Yapraklar</b>' &&
                !el('lesson').querySelector('b')
                """));
            evaluate("""
                window.sent = null;
                el('reset').click(); el('teacher').click();
                document.querySelector('[value=quiz]').click();
                el('add').click();
                [...el('questions').children].forEach((row,i) => {
                    row.querySelector('textarea').value = ['Başkent?', '2 + 3?'][i];
                    const values = [['Ankara','İzmir'], ['3','4','5','6']][i];
                    row.querySelectorAll('input').forEach((field,j) => field.value = values[j] || '');
                });
                """);
            roundTrip("TT1E-Q-");
            assertEquals("true", evaluate("""
                el('lesson').querySelectorAll('fieldset').length === 2 &&
                el('lesson').querySelectorAll('input').length === 6 &&
                el('lesson').textContent.includes('Başkent?') && el('lesson').textContent.includes('2 + 3?')
                """));
            evaluate("el('lesson').querySelectorAll('fieldset').forEach(f => f.querySelector('input').click())");
            assertEquals("2", evaluate("el('lesson').querySelectorAll('input:checked').length"));
        }
    }
}
