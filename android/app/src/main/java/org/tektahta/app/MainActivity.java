package org.tektahta.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import org.tektahta.nearby.TekTahtaNearby;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TekTahtaTTSPlugin.class);
        registerPlugin(TekTahtaSharePlugin.class);
        registerPlugin(TekTahtaNearby.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
