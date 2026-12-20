package org.tektahta.nearby;

import static com.google.android.gms.nearby.connection.ConnectionsStatusCodes.*;

final class NearbyErrors {
    private NearbyErrors() {}

    static String message(int code) {
        String reason = switch (code) {
            case MISSING_PERMISSION_ACCESS_WIFI_STATE -> "ACCESS_WIFI_STATE izni eksik. Wi-Fi durumu okunamıyor.";
            case MISSING_PERMISSION_CHANGE_WIFI_STATE -> "CHANGE_WIFI_STATE izni eksik. Wi-Fi durumu değiştirilemiyor.";
            case MISSING_PERMISSION_NEARBY_WIFI_DEVICES -> "NEARBY_WIFI_DEVICES izni eksik. Yakındaki Wi-Fi cihazları bulunamıyor.";
            case MISSING_PERMISSION_BLUETOOTH -> "BLUETOOTH izni eksik.";
            case MISSING_PERMISSION_BLUETOOTH_ADMIN -> "BLUETOOTH_ADMIN izni eksik.";
            case MISSING_PERMISSION_BLUETOOTH_SCAN -> "BLUETOOTH_SCAN izni eksik. Bluetooth taraması yapılamıyor.";
            case MISSING_PERMISSION_BLUETOOTH_ADVERTISE -> "BLUETOOTH_ADVERTISE izni eksik. Cihaz diğer telefonlara görünemiyor.";
            case MISSING_PERMISSION_BLUETOOTH_CONNECT -> "BLUETOOTH_CONNECT izni eksik. Bluetooth bağlantısı kurulamıyor.";
            case MISSING_PERMISSION_ACCESS_COARSE_LOCATION -> "ACCESS_COARSE_LOCATION (yaklaşık konum) izni eksik.";
            case MISSING_PERMISSION_ACCESS_FINE_LOCATION -> "ACCESS_FINE_LOCATION (hassas konum) izni eksik.";
            case MISSING_PERMISSION_RECORD_AUDIO -> "RECORD_AUDIO (mikrofon) izni eksik.";
            case MISSING_SETTING_LOCATION_MUST_BE_ON -> "Telefonun konum ayarını açın.";
            case STATUS_CONNECTION_REJECTED -> "Diğer telefon bağlantıyı reddetti.";
            default -> "Bağlantıyı ve iki telefonun Bluetooth ve Wi-Fi ayarlarını kontrol edin.";
        };
        return "Nearby hatası (" + code + "). " + reason;
    }
}
