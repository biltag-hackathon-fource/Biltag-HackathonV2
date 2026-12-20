package org.tektahta.nearby;

import android.os.SystemClock;
import android.view.inputmethod.InputMethodManager;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class KeyboardTest {
    // Test cihazında ekran klavyesi etkin olmalı.
    @Test public void webViewEndsAtKeyboard() {
        try (var scenario = ActivityScenario.launch(ProbeActivity.class)) {
            var ready = new AtomicBoolean();
            long end = SystemClock.elapsedRealtime() + 20000;
            while (!ready.get() && SystemClock.elapsedRealtime() < end) {
                scenario.onActivity(activity -> {
                    var web = activity.getBridge().getWebView();
                    web.requestFocus();
                    web.evaluateJavascript("document.getElementById('key')?.focus(); document.activeElement?.id === 'key'",
                        value -> ready.set("true".equals(value)));
                });
                SystemClock.sleep(150);
            }
            assertTrue("Şifre alanı odaklanamadı", ready.get());
            scenario.onActivity(activity -> activity.getSystemService(InputMethodManager.class)
                .showSoftInput(activity.getBridge().getWebView(), 0));
            var gap = new AtomicInteger(Integer.MAX_VALUE);
            int stable = 0;
            end = SystemClock.elapsedRealtime() + 8000;
            while (stable < 5 && SystemClock.elapsedRealtime() < end) {
                int previous = gap.get();
                scenario.onActivity(activity -> {
                    var web = activity.getBridge().getWebView();
                    var root = web.getRootView();
                    var insets = ViewCompat.getRootWindowInsets(root);
                    int ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
                    if (ime == 0) return;
                    int[] xy = new int[2];
                    web.getLocationInWindow(xy);
                    int bottom = xy[1] + web.getHeight();
                    int keyboard = root.getHeight() - ime;
                    gap.set(keyboard - bottom);
                    android.util.Log.i("ProbeKeyboard", "ime=" + ime + " keyboardTop=" + keyboard
                        + " webBottom=" + bottom + " gap=" + gap.get());
                });
                stable = gap.get() != Integer.MAX_VALUE && gap.get() == previous ? stable + 1 : 0;
                SystemClock.sleep(150);
            }
            assertTrue("Ekran klavyesi açılmadı", stable == 5);
            assertEquals("Klavye ile WebView arasındaki boşluk (px)", 0, gap.get(), 2);
        }
    }
}
