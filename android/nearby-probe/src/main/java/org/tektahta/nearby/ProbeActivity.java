package org.tektahta.nearby;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class ProbeActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(TekTahtaNearby.class);
        // Capacitor SystemBars klavye ve sistem çubuklarının boşluğunu zaten uygular.
        super.onCreate(state);
    }
}
