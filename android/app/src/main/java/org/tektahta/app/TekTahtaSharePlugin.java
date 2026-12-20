package org.tektahta.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.RouteInfo;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "TekTahtaShare")
public class TekTahtaSharePlugin extends Plugin {

    private static final int DEFAULT_PORT = 3847;
    private static final int MAX_PACKET_COUNT = 8;
    private static final int MAX_PACKET_LENGTH = 65536;
    private static final int SOCKET_TIMEOUT_MS = 3000;
    private static final int WORKER_THREADS = 4;

    private final Object serverLock = new Object();
    private ServerSocket serverSocket;
    private volatile boolean running = false;
    private volatile byte[] packetsJsonBytes = null;
    private Thread acceptThread;
    private ExecutorService workerPool;

    private void ensureWorkerPool() {
        if (workerPool == null || workerPool.isShutdown()) {
            workerPool = Executors.newFixedThreadPool(WORKER_THREADS);
        }
    }

    private void handleClient(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(SOCKET_TIMEOUT_MS);
            BufferedReader reader = new BufferedReader(
                new InputStreamReader(s.getInputStream(), StandardCharsets.US_ASCII)
            );
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }

            // İstek başlıklarını en fazla 32 satır okuyup temizle.
            int headerCount = 0;
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty() && headerCount < 32) {
                headerCount += 1;
            }

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                sendResponse(s.getOutputStream(), 400, "Bad Request", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                return;
            }

            String method = parts[0];
            String rawPath = parts[1];
            int queryIndex = rawPath.indexOf('?');
            String path = queryIndex >= 0 ? rawPath.substring(0, queryIndex) : rawPath;

            if ("OPTIONS".equals(method)) {
                sendResponse(s.getOutputStream(), 204, "No Content", new byte[0]);
                return;
            }

            if (!"GET".equals(method)) {
                sendResponse(s.getOutputStream(), 405, "Method Not Allowed", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                return;
            }

            if ("/health".equals(path)) {
                byte[] body = "{\"ok\":true,\"service\":\"tek-tahta-share\"}".getBytes(StandardCharsets.UTF_8);
                sendResponse(s.getOutputStream(), 200, "OK", body);
                return;
            }

            if ("/packets".equals(path)) {
                byte[] body = packetsJsonBytes;
                if (body == null) {
                    sendResponse(s.getOutputStream(), 404, "Not Found", "{\"ok\":false,\"error\":\"no_broadcast\"}".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                sendResponse(s.getOutputStream(), 200, "OK", body);
                return;
            }

            sendResponse(s.getOutputStream(), 404, "Not Found", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // İstemci bağlantıyı erken kapattığında sessizce çıkılır.
        }
    }

    private void sendResponse(OutputStream out, int status, String reason, byte[] body) throws IOException {
        String headers =
            "HTTP/1.1 " + status + " " + reason + "\r\n" +
            "Content-Type: application/json; charset=utf-8\r\n" +
            "Content-Length: " + body.length + "\r\n" +
            "Cache-Control: no-store\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, OPTIONS\r\n" +
            "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (body.length > 0) {
            out.write(body);
        }
        out.flush();
    }

    private void startServerIfNeeded() throws IOException {
        synchronized (serverLock) {
            if (running && serverSocket != null && !serverSocket.isClosed()) {
                return;
            }

            ensureWorkerPool();
            ServerSocket ss = new ServerSocket();
            ss.setReuseAddress(true);
            ss.bind(new InetSocketAddress("0.0.0.0", DEFAULT_PORT));
            serverSocket = ss;
            running = true;

            acceptThread = new Thread(() -> {
                while (running) {
                    try {
                        Socket client = ss.accept();
                        ExecutorService pool = workerPool;
                        if (pool != null && !pool.isShutdown()) {
                            pool.submit(() -> handleClient(client));
                        } else {
                            client.close();
                        }
                    } catch (IOException e) {
                        if (!running) {
                            break;
                        }
                    }
                }
            }, "TekTahtaShareAccept");
            acceptThread.setDaemon(true);
            acceptThread.start();
        }
    }

    private void stopServer() {
        synchronized (serverLock) {
            running = false;
            packetsJsonBytes = null;
            if (serverSocket != null) {
                try {
                    serverSocket.close();
                } catch (IOException ignored) {
                    // Zaten kapalı olabilir.
                }
                serverSocket = null;
            }
            acceptThread = null;
        }
    }

    @PluginMethod
    public void startBroadcast(PluginCall call) {
        JSArray rawPackets = call.getArray("packets");
        if (rawPackets == null || rawPackets.length() == 0) {
            call.reject("En az bir TT1 paketi gereklidir.");
            return;
        }

        if (rawPackets.length() > MAX_PACKET_COUNT) {
            call.reject("Çok fazla paket gönderildi.");
            return;
        }

        JSONArray validPackets = new JSONArray();
        try {
            for (int i = 0; i < rawPackets.length(); i++) {
                String token = rawPackets.getString(i);
                if (token == null) {
                    continue;
                }
                String cleaned = token.trim();
                if (
                    cleaned.isEmpty() ||
                    cleaned.length() > MAX_PACKET_LENGTH ||
                    (!cleaned.startsWith("TT1-") && !cleaned.startsWith("TT1E-"))
                ) {
                    call.reject("Geçersiz TT1 paket biçimi.");
                    return;
                }
                validPackets.put(cleaned);
            }
        } catch (JSONException e) {
            call.reject("Paket listesi okunamadı.", e);
            return;
        }

        if (validPackets.length() == 0) {
            call.reject("Geçerli bir TT1 paketi bulunamadı.");
            return;
        }

        String title = call.getString("title", "");
        if (title == null) {
            title = "";
        }

        JSONObject payload = new JSONObject();
        try {
            payload.put("ok", true);
            payload.put("title", title.trim());
            payload.put("packets", validPackets);
        } catch (JSONException e) {
            call.reject("Yayın verisi hazırlanamadı.", e);
            return;
        }

        packetsJsonBytes = payload.toString().getBytes(StandardCharsets.UTF_8);

        try {
            startServerIfNeeded();
        } catch (IOException e) {
            packetsJsonBytes = null;
            call.reject("Yerel yayın başlatılamadı: " + e.getMessage(), e);
            return;
        }

        JSObject result = new JSObject();
        result.put("running", true);
        result.put("port", DEFAULT_PORT);
        result.put("packetCount", validPackets.length());
        call.resolve(result);
    }

    @PluginMethod
    public void stopBroadcast(PluginCall call) {
        stopServer();
        JSObject result = new JSObject();
        result.put("running", false);
        call.resolve(result);
    }

    @PluginMethod
    public void getBroadcastStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("running", running && packetsJsonBytes != null);
        result.put("port", DEFAULT_PORT);
        call.resolve(result);
    }

    @PluginMethod
    public void getGatewayIp(PluginCall call) {
        String gatewayIp = "";
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext()
                .getApplicationContext()
                .getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) {
                Network network = cm.getActiveNetwork();
                if (network != null) {
                    LinkProperties props = cm.getLinkProperties(network);
                    if (props != null) {
                        List<RouteInfo> routes = props.getRoutes();
                        for (RouteInfo route : routes) {
                            if (route.isDefaultRoute()) {
                                InetAddress gw = route.getGateway();
                                if (gw instanceof Inet4Address) {
                                    String addr = gw.getHostAddress();
                                    if (addr != null && !addr.isEmpty() && !"0.0.0.0".equals(addr)) {
                                        gatewayIp = addr;
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            gatewayIp = "";
        }

        JSObject result = new JSObject();
        result.put("gatewayIp", gatewayIp);
        result.put("port", DEFAULT_PORT);
        call.resolve(result);
    }

    @Override
    protected void handleOnDestroy() {
        stopServer();
        if (workerPool != null) {
            workerPool.shutdownNow();
            workerPool = null;
        }
        super.handleOnDestroy();
    }
}
