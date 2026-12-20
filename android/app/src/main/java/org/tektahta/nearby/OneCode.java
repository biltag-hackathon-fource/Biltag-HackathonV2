package org.tektahta.nearby;

import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

// Tek bir şifreli ders notu (T/S/I) veya soru paketi (Q) taşınır.
// CRC, paket başlığı ve şifreli içerik packet.js tarafından ayrıca doğrulanır.
final class OneCode {
    private static final int LIMIT = 32 * 1024;
    private static final Pattern TOKEN = Pattern.compile("TT1E-[TSIQ]-[A-Za-z0-9_-]++[.][0-9a-f]{8}");

    static byte[] encode(String code) {
        if (code == null || code.length() > LIMIT || !TOKEN.matcher(code).matches()) {
            throw new IllegalArgumentException("Tek bir şifreli not veya soru paketi gerekli (en fazla 32 KiB).");
        }
        return code.getBytes(StandardCharsets.US_ASCII);
    }

    static String decode(byte[] bytes) {
        if (bytes == null || bytes.length > LIMIT) throw new IllegalArgumentException("Geçersiz veri boyutu.");
        String code = new String(bytes, StandardCharsets.US_ASCII);
        if (!TOKEN.matcher(code).matches()) throw new IllegalArgumentException("Geçersiz not veya soru kodu.");
        return code;
    }

    private OneCode() {}
}
