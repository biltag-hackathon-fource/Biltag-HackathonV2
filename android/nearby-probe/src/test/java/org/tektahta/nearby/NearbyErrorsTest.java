package org.tektahta.nearby;

import static org.junit.Assert.*;
import org.junit.Test;

public class NearbyErrorsTest {
    @Test public void wifiErrorsIdentifyTheExactPermission() {
        assertTrue(NearbyErrors.message(8032).contains("(8032). ACCESS_WIFI_STATE izni eksik"));
        assertTrue(NearbyErrors.message(8033).contains("(8033). CHANGE_WIFI_STATE izni eksik"));
    }

    @Test public void identifiesBluetoothAndLocationPermissions() {
        assertTrue(NearbyErrors.message(8029).contains("NEARBY_WIFI_DEVICES"));
        assertTrue(NearbyErrors.message(8037).contains("BLUETOOTH_SCAN"));
        assertTrue(NearbyErrors.message(8038).contains("BLUETOOTH_ADVERTISE"));
        assertTrue(NearbyErrors.message(8039).contains("BLUETOOTH_CONNECT"));
        assertTrue(NearbyErrors.message(8036).contains("ACCESS_FINE_LOCATION"));
    }

    @Test public void otherErrorsDoNotInventAMissingPermission() {
        assertTrue(NearbyErrors.message(8025).contains("konum ayarını"));
        assertTrue(NearbyErrors.message(9999).contains("(9999)"));
        assertFalse(NearbyErrors.message(9999).contains("izni eksik"));
    }
}
