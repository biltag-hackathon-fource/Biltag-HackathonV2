# Tek Tahta · Nearby denemesi

İki fiziksel Android telefonda tek bir şifreli Standart ders kodunu uçak modunda denemek için kullanılır. Normal uygulamanın sunucu ayarları ve paylaşım ekranı değişmez. Deneme paketi `org.tektahta.nearby` adıyla ayrı kurulur.

## Derleme

Depo kökünde bağımlılıklar kurulu olmalı. Android SDK ve JDK 21 kullanılan Windows ortamında şu komutları çalıştırın.

```powershell
cd android
.\gradlew.bat -PnearbyProbe :nearby-probe:assembleDebug :nearby-probe:testDebugUnitTest :nearby-probe:lintDebug
```

Her iki telefona da aynı `nearby-probe/build/outputs/apk/debug/nearby-probe-debug.apk` dosyasını kurun. Google Play Hizmetleri ve Android System WebView önceden güncel olmalı.

## İki telefonla deneme

1. İki telefonda uçak modunu açın. Sonra Bluetooth ve Wi-Fi’yi yeniden açın. Bir Wi-Fi ağına bağlanmayın. Erişim noktası ve USB internet paylaşımı kapalı kalsın.
2. İki telefonda da **Tek Tahta Deneme** ekranını açın. Uygulamaları ön planda tutun.
3. Öğretmen telefonunda denemeye özel 4–32 karakterlik şifre belirleyip **Dersi gönder** seçin. Öğrenci telefonunda **Dersi bul** seçin. Yakın cihaz izinlerini ve eski Android sürümlerinde konum iznini verin.
4. Eşleştirme numaralarını karşılaştırın. Aynıysa iki telefonda da onaylayın. Farklıysa reddedin.
5. İki ekranda görünen bayt sayısı ve kontrol değeri eşleşmeli. Öğrenci telefonunda ders şifresini ayrıca yazıp **Dersi aç** seçin. Eşleştirme numarası ders şifresi olarak kullanılmaz.
6. Başarılı denemede öğrenci ekranında **Ders açıldı. İşlem ve anlatım doğrulandı.** mesajı ve `34/28 = 17/14` görünür. Sadece gönderildi mesajı yeterli değildir.

Bağlantı 90 saniyede kurulamazsa iki tarafta da yeniden deneyin. Başarısız olursa cihaz modellerini, Android sürümlerini, son aşamayı ve varsa Nearby hata numarasını kaydedin. Şifreyi ve ders kodunu kaydetmeyin.

## Ana uygulamaya geçiş

Denemenin ikinci sürümünde (`versionCode 2`) Wi-Fi izinlerinin Android 12L sınırı kaldırıldı. Nearby ana uygulamaya eklenirken `android/app/src/main/AndroidManifest.xml` dosyasına da aşağıdaki izinleri `maxSdkVersion` olmadan ekleyin. Birleştirilmiş APK'da iki izni de kontrol edin. Eksik olduklarında Nearby sırasıyla 8032 ve 8033 kodlarını döndürür.

```xml
<uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
<uses-permission android:name="android.permission.CHANGE_WIFI_STATE" />
```

## Kapsam

`P2P_POINT_TO_POINT` kullanılır. `frontend/fractions.js` içindeki hazır kalıp ile `2/4 + 5/7` anlatımı oluşturulur. `frontend/packet.js` şifreler ve alıcıda içeriği doğrular. Yalnızca bir `TT1E-S` kodu tek bir BYTES aktarımıyla gönderilir. Sınıf şifresi gönderilmez. Paket en fazla 32 KiB olabilir. Deneme uygulaması uçak modunu ve doğrulanmış internet bağlantısı olmadığını başlangıçta ve aktarım sonunda denetler. Çoklu öğrenci dağıtımı, diğer düzeyler ve kalıcı kayıt kapsam dışındadır.

Birim testleri veri biçimi ve boyut sınırını sınar. Fiziksel aktarımın kanıtı için iki cihazda yukarıdaki adımların tamamlanması gerekir.
