package org.tektahta.nearby;

import android.os.SystemClock;
import android.view.inputmethod.InputMethodManager;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.tektahta.app.MainActivity;
import static org.junit.Assert.*;

// Ana uygulamanın iki ekranı ve gerçek şifreli paketler. Yalnızca radyo aktarımı taklit edilir.
@RunWith(AndroidJUnit4.class)
public class IntegratedNearbyTest {
    private ActivityScenario<MainActivity> screen;

    private String js(String expression) throws Exception {
        var result = new CompletableFuture<String>();
        screen.onActivity(activity -> activity.getBridge().getWebView()
            .evaluateJavascript(expression, result::complete));
        return result.get(10, TimeUnit.SECONDS);
    }

    private void waitFor(String expression) throws Exception {
        long end = SystemClock.elapsedRealtime() + 20000;
        do {
            if ("true".equals(js(expression))) return;
            SystemClock.sleep(120);
        } while (SystemClock.elapsedRealtime() < end);
        fail(expression + " / " + js("[location.pathname, document.getElementById('nearby-status')?.textContent,document.getElementById('error-alert')?.textContent]"));
    }

    private String send(String prefix) throws Exception {
        js("window.sent=null; el('nearby-key').value='deneme'; el('nearby-send').click()");
        waitFor("window.sent !== null && !el('nearby-fields').disabled");
        String code = new JSONArray("[" + js("window.sent") + "]").getString(0);
        assertTrue(code.startsWith("TT1E-" + prefix + "-"));
        js("el('nearby-close').click()");
        SystemClock.sleep(120);
        return OneCode.decode(OneCode.encode(code));
    }

    private void receive(String code) throws Exception {
        js("window.inbox=" + JSONObject.quote(code) + "; el('nearby-receive').click()");
        waitFor("!el('nearby-unlock').hidden");
        js("el('nearby-key').value='hata'; el('nearby-unlock').requestSubmit()");
        waitFor("el('nearby-status').hasAttribute('data-error')");
        js("el('nearby-key').value='deneme'; el('nearby-unlock').requestSubmit()");
        waitFor("!el('lesson-header').hidden && !el('nearby-dialog').open");
    }

    @Test public void teacherToStudentOffline() throws Exception {
        try (var scenario = ActivityScenario.launch(MainActivity.class)) {
            screen = scenario;
            waitFor("document.querySelector('[data-nearby-send]')?.hidden === false && !document.getElementById('board-text').disabled");
            js("""
                window.el = id => document.getElementById(id);
                window.share = () => document.querySelector('[data-nearby-send]').click();
                window.Capacitor.Plugins.TekTahtaNearby.start = async request => {
                    if (Object.keys(request).sort().join() !== 'code,role') throw Error('Beklenmeyen alan');
                    window.sent = request.code;
                    return {};
                };
                el('board-text').value = '7/10 + 4/15';
                el('board-text').dispatchEvent(new Event('input'));
                el('generate-local-btn').click();
                """);
            waitFor("el('level-standard').value.includes('29/30')");
            js("share()");
            waitFor("el('nearby-level').value==='standard' && el('nearby-preview').textContent.includes('29/30')");
            assertEquals("true", js("el('nearby-dialog').scrollWidth <= el('nearby-dialog').clientWidth + 1"));
            js("el('nearby-level').value='advanced';el('nearby-level').dispatchEvent(new Event('input',{bubbles:true}))");
            String advanced = send("I");
            js("""
                share(); el('nearby-level').value='custom';
                el('nearby-level').dispatchEvent(new Event('input',{bubbles:true}));
                el('nearby-title').value='Coğrafya'; el('nearby-material').value='Göller <b>ve akarsular</b>';
                """);
            String note = send("S");
            js("""
                share(); document.querySelector('[value=quiz]').click(); el('nearby-add').click();
                [...el('nearby-questions').children].forEach((row,i) => {
                    row.querySelector('textarea').value = ['Başkent?', '2 + 3?'][i];
                    const values = [['Ankara','İzmir'], ['3','4','5','6']][i];
                    row.querySelectorAll('input').forEach((field,j) => field.value = values[j] || '');
                });
                """);
            String quiz = send("Q");
            js("el('student-link').click()");
            waitFor("document.getElementById('nearby-receive')?.offsetWidth > 0");
            js("""
                window.el = id => document.getElementById(id);
                window.Capacitor.Plugins.TekTahtaNearby.start = async request => ({ code: window.inbox });
                """);
            receive(advanced);
            assertEquals("true", js("el('material-text').textContent.includes('29/30') && el('level-badge').textContent.includes('İleri')"));
            js("el('back-to-packets-btn').click()");
            receive(note);
            assertEquals("true", js("el('material-text').textContent==='Göller <b>ve akarsular</b>' && !el('material-text').children.length"));
            js("el('back-to-packets-btn').click()");
            receive(quiz);
            assertEquals("true", js("""
                el('questions').querySelectorAll('fieldset').length === 2 &&
                el('questions').querySelectorAll('input').length === 6 &&
                el('submit-button').hidden && el('material-section').hidden
                """));
            js("el('questions').querySelectorAll('fieldset').forEach(f=>f.querySelector('input').click())");
            assertEquals("true", js("el('progress-text').textContent.includes('2 / 2')"));
            js("el('back-to-packets-btn').click(); el('offline-packet-list').querySelector('button').click()");
            waitFor("el('manual-packet-details').open");
            js("el('packet-passcode').value='deneme'; el('decode-packet-btn').click()");
            waitFor("!el('quiz-section').hidden && el('questions').textContent.includes('Başkent?')");
            js("document.querySelector('.practice-link').click()");
            waitFor("document.getElementById('practice')?.hidden === false");
            js("document.getElementById('practice-input').value='1/2 + 1/3';document.getElementById('practice-form').requestSubmit()");
            waitFor("document.getElementById('practice-equation').textContent.includes('5/6')");
        }
    }

    @Test public void keyboardFitsSharingDialog() throws Exception {
        try (var scenario = ActivityScenario.launch(MainActivity.class)) {
            screen = scenario;
            waitFor("document.querySelector('[data-nearby-send]')?.hidden === false");
            js("document.querySelector('[data-nearby-send]').click(); document.getElementById('nearby-key').focus()");
            SystemClock.sleep(300);
            scenario.onActivity(activity -> activity.getSystemService(InputMethodManager.class)
                .showSoftInput(activity.getBridge().getWebView(), 0));
            var gap = new java.util.concurrent.atomic.AtomicInteger(Integer.MAX_VALUE);
            int stable = 0;
            long end = SystemClock.elapsedRealtime() + 10000;
            while (stable < 5 && SystemClock.elapsedRealtime() < end) {
                int previous = gap.get();
                scenario.onActivity(activity -> {
                    var web = activity.getBridge().getWebView();
                    var root = web.getRootView();
                    int ime = ViewCompat.getRootWindowInsets(root).getInsets(WindowInsetsCompat.Type.ime()).bottom;
                    if (ime == 0) return;
                    int[] xy = new int[2];
                    web.getLocationInWindow(xy);
                    gap.set(root.getHeight() - ime - xy[1] - web.getHeight());
                });
                stable = gap.get() != Integer.MAX_VALUE && gap.get() == previous ? stable + 1 : 0;
                SystemClock.sleep(150);
            }
            assertTrue("Ekran klavyesi açılmadı", stable == 5);
            assertEquals("Klavye boşluğu (px)", 0, gap.get(), 2);
        }
    }
}
