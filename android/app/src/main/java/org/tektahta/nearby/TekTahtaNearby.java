package org.tektahta.nearby;

import android.app.AlertDialog;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.*;
import java.util.ArrayList;

@CapacitorPlugin(name = "TekTahtaNearby", permissions = {
    @Permission(alias = "location", strings = {"android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION"}),
    @Permission(alias = "bluetooth", strings = {"android.permission.BLUETOOTH_SCAN",
        "android.permission.BLUETOOTH_CONNECT", "android.permission.BLUETOOTH_ADVERTISE"}),
    @Permission(alias = "wifi", strings = {"android.permission.NEARBY_WIFI_DEVICES"}),
    @Permission(alias = "local", strings = {"android.permission.ACCESS_LOCAL_NETWORK"})
})
public class TekTahtaNearby extends Plugin {
    private static final String SERVICE = "org.tektahta.nearby.tt1e.v1";
    private static final Strategy STRATEGY = Strategy.P2P_POINT_TO_POINT;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private Session active;
    private PluginCall awaitingPermissions;

    private String[] missing() {
        int api = Build.VERSION.SDK_INT;
        var aliases = new ArrayList<String>();
        if (api <= 32) aliases.add("location");
        if (api >= 31) aliases.add("bluetooth");
        if (api >= 33) aliases.add("wifi");
        if (api >= 37) aliases.add("local");
        aliases.removeIf(alias -> getPermissionState(alias) == PermissionState.GRANTED);
        return aliases.toArray(new String[0]);
    }

    // Uçak modu denetimi yalnızca bağımsız deney APK'sında zorunlu.
    private boolean connectionAllowed() {
        if (!getConfig().getBoolean("requireAirplaneMode", false)) return true;
        var context = getContext();
        var network = context.getSystemService(ConnectivityManager.class);
        var caps = network.getNetworkCapabilities(network.getActiveNetwork());
        return Settings.Global.getInt(context.getContentResolver(), Settings.Global.AIRPLANE_MODE_ON, 0) == 1
            && (caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED));
    }

    @PluginMethod
    public void start(PluginCall call) {
        ui.post(() -> {
            if (active != null || awaitingPermissions != null) {
                call.reject("Bir aktarım zaten sürüyor.");
                return;
            }
            if (!connectionAllowed()) {
                call.reject("Uçak modunu açın ve bağlı Wi-Fi ağından ayrılın. Bluetooth ve Wi-Fi açık kalsın.");
                return;
            }
            int status = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext());
            if (status != ConnectionResult.SUCCESS) {
                call.reject("Google Play Hizmetleri hazır değil (" + status + ").");
                return;
            }
            String[] needed = missing();
            if (needed.length == 0) begin(call);
            else {
                awaitingPermissions = call;
                requestPermissionForAliases(needed, call, "afterPermissions");
            }
        });
    }

    @PermissionCallback
    private void afterPermissions(PluginCall call) {
        if (call != awaitingPermissions) return;
        awaitingPermissions = null;
        if (missing().length > 0) {
            call.reject("Gerekli yakın cihaz veya konum izni eksik. Uygulama izinlerini kontrol edin.");
            return;
        }
        begin(call);
    }

    private void begin(PluginCall call) {
        try {
            boolean send = "send".equals(call.getString("role"));
            if (!send && !"receive".equals(call.getString("role"))) {
                call.reject("Öğretmen veya öğrenci seçin.");
                return;
            }
            active = new Session(call, send ? OneCode.encode(call.getString("code")) : null);
            active.start();
        } catch (IllegalArgumentException e) {
            call.reject(e.getMessage());
        } catch (SecurityException e) {
            if (active != null) active.fail("Yakındaki cihazlara erişim izni yok.");
            else call.reject("Yakındaki cihazlara erişim izni yok.");
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        ui.post(() -> {
            stop();
            call.resolve();
        });
    }

    private void stop() {
        if (awaitingPermissions != null) {
            awaitingPermissions.reject("İptal edildi.");
            awaitingPermissions = null;
        }
        if (active != null) active.fail("Aktarım durduruldu.");
    }

    @Override protected void handleOnStop() { stop(); }
    @Override protected void handleOnDestroy() { stop(); }

    // Her deneme kendi geri çağrılarını taşır. Geç kalan olaylar yeni denemeye dokunamaz.
    private final class Session extends ConnectionLifecycleCallback {
        final ConnectionsClient client = Nearby.getConnectionsClient(getActivity());
        final PluginCall call;
        final byte[] outgoing;
        final Runnable timeout = () -> fail("90 saniyede aktarım tamamlanmadı. İki telefonda da yeniden deneyin.");
        String peer;
        AlertDialog prompt;
        boolean accepted;
        boolean connected;
        Long sentId;

        Session(PluginCall call, byte[] outgoing) {
            this.call = call;
            this.outgoing = outgoing;
        }

        private void progress(String text) {
            if (active == this) notifyListeners("progress", new JSObject().put("message", text));
        }

        void start() {
            ui.postDelayed(timeout, 90000);
            if (outgoing != null) {
                client.startAdvertising("Tek Tahta", SERVICE, this,
                    new AdvertisingOptions.Builder().setStrategy(STRATEGY).build())
                    .addOnSuccessListener(v -> { if (peer == null) progress("Öğrenci bekleniyor…"); })
                    .addOnFailureListener(this::error);
            } else {
                client.startDiscovery(SERVICE, discovery,
                    new DiscoveryOptions.Builder().setStrategy(STRATEGY).build())
                    .addOnSuccessListener(v -> { if (peer == null) progress("Öğretmen aranıyor…"); })
                    .addOnFailureListener(this::error);
            }
        }

        final EndpointDiscoveryCallback discovery = new EndpointDiscoveryCallback() {
            @Override public void onEndpointFound(String id, DiscoveredEndpointInfo info) {
                if (active != Session.this || peer != null || !SERVICE.equals(info.getServiceId())) return;
                peer = id;
                client.stopDiscovery();
                progress("Öğretmen bulundu. Bağlantı kuruluyor…");
                client.requestConnection("Öğrenci", id, Session.this).addOnFailureListener(Session.this::error);
            }
            @Override public void onEndpointLost(String id) {}
        };

        @Override public void onConnectionInitiated(String id, ConnectionInfo info) {
            if (active != this) return;
            if (peer != null && !peer.equals(id)) {
                client.rejectConnection(id);
                return;
            }
            if (prompt != null || accepted) return;
            peer = id;
            if (outgoing != null) client.stopAdvertising();
            String digits = info.getAuthenticationDigits();
            if (digits == null || digits.isEmpty()) {
                fail("Eşleştirme numarası alınamadı.");
                return;
            }
            prompt = new AlertDialog.Builder(getActivity())
                .setTitle("Eşleştirme • " + digits)
                .setMessage("Diğer telefonda da aynı numara görünüyor mu? Bu numara ders şifresinden farklıdır.")
                .setNegativeButton("Reddet", (d, which) -> {
                    if (active != this) return;
                    client.rejectConnection(id);
                    fail("Eşleştirme reddedildi.");
                })
                .setPositiveButton("Aynı, onayla", (d, which) -> {
                    if (active != this) return;
                    accepted = true;
                    progress("Diğer telefonun onayı bekleniyor…");
                    client.acceptConnection(id, payloads).addOnFailureListener(this::error);
                })
                .setOnCancelListener(d -> fail("Eşleştirme iptal edildi."))
                .show();
        }

        @Override public void onConnectionResult(String id, ConnectionResolution result) {
            if (active != this || !id.equals(peer) || connected) return;
            if (!result.getStatus().isSuccess()) {
                fail(NearbyErrors.message(result.getStatus().getStatusCode()));
                return;
            }
            if (!accepted) {
                fail("Eşleştirme onaylanmadı.");
                return;
            }
            connected = true;
            if (outgoing == null) {
                progress("Bağlandı. Şifreli materyal bekleniyor…");
                return;
            }
            if (!connectionAllowed()) {
                fail("Uçak modu veya internet bağlantısı değişti.");
                return;
            }
            Payload payload = Payload.fromBytes(outgoing);
            sentId = payload.getId();
            progress("Bir TT1E kodu gönderiliyor…");
            client.sendPayload(id, payload).addOnFailureListener(this::error);
        }

        @Override public void onDisconnected(String id) {
            if (id.equals(peer)) fail("Aktarım tamamlanmadan bağlantı kesildi.");
        }

        final PayloadCallback payloads = new PayloadCallback() {
            @Override public void onPayloadReceived(String id, Payload payload) {
                if (active != Session.this || !id.equals(peer) || !accepted || outgoing != null) return;
                if (receivedId != null || payload.getType() != Payload.Type.BYTES) {
                    client.cancelPayload(payload.getId());
                    fail("Yalnızca bir metin kodu kabul edilir.");
                    return;
                }
                try {
                    // BYTES tek parçada gelir. Bu paketin SUCCESS olayını bekle.
                    received = OneCode.decode(payload.asBytes());
                    receivedId = payload.getId();
                } catch (IllegalArgumentException e) {
                    fail(e.getMessage());
                }
            }

            String received;
            Long receivedId;

            @Override public void onPayloadTransferUpdate(String id, PayloadTransferUpdate update) {
                if (active != Session.this || !id.equals(peer)) return;
                Long expected = outgoing != null ? sentId : receivedId;
                if (expected == null || expected != update.getPayloadId()) return;
                switch (update.getStatus()) {
                    case PayloadTransferUpdate.Status.SUCCESS:
                        finish(received);
                        break;
                    case PayloadTransferUpdate.Status.FAILURE:
                    case PayloadTransferUpdate.Status.CANCELED:
                        fail("Aktarım tamamlanamadı.");
                        break;
                }
            }
        };

        void error(Exception e) {
            fail(e instanceof ApiException api
                ? NearbyErrors.message(api.getStatusCode())
                : "Nearby işlemi başarısız oldu. Bluetooth, Wi-Fi ve konum ayarlarını kontrol edin.");
        }

        void fail(String message) {
            if (active != this) return;
            close();
            call.reject(message);
        }

        void finish(String code) {
            if (active != this) return;
            if (!connectionAllowed()) {
                fail("Uçak modu veya internet bağlantısı değişti.");
                return;
            }
            close();
            JSObject result = new JSObject();
            if (code != null) result.put("code", code);
            call.resolve(result);
        }

        void close() {
            active = null;
            ui.removeCallbacks(timeout);
            if (prompt != null) prompt.dismiss();
            client.stopAdvertising();
            client.stopDiscovery();
            client.stopAllEndpoints();
        }
    }
}
