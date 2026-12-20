# Tek Tahta · Nearby denemesi

**Günlük kullanım için [ana Tek Tahta uygulamasını](../../docs/nearby.md) derleyin.** Bu klasör yalnızca bağlantıyı izole biçimde sınamak için korunuyor. Uygulamaların ikisi de ana modüldeki aynı Android aktarım kodunu kullanır.

İki fiziksel Android telefon arasında uçak modunda ders notu veya çoktan seçmeli soru paketi gönderir. Normal uygulamanın sunucu ayarları ve paylaşım ekranı değişmez. Deneme paketi `org.tektahta.nearby` adıyla ayrı kurulur. İki telefonda da sürüm 1.1 (`versionCode 3`) bulunmalı. Eski alıcı yalnızca sabit kesir örneğini kabul eder.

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
3. **Öğretmen** ekranında **Ders notu** veya **Soru** seçin. Notu yazın veya örnek notu yükleyip düzenleyin. Sorularda metni ve en az A ve B seçeneklerini doldurun. **Soru ekle** ile aynı pakete başka sorular ekleyebilirsiniz. 4–32 karakterlik bir ders şifresi belirleyip gönderin. Karşı telefonda **Öğrenci** ve ardından **Materyali bul** seçin. İstenen yakın cihaz veya konum izinlerini verin.
4. Eşleştirme numaralarını karşılaştırın. Aynıysa iki telefonda da onaylayın. Farklıysa reddedin.
5. İki ekranda görünen bayt sayısı ve kontrol değeri eşleşmeli. Öğrenci telefonunda ders şifresini ayrıca yazıp **Materyali aç** seçin. Eşleştirme numarası ders şifresi olarak kullanılmaz.
6. Öğrencide asıl notun başlık ve metnini veya soruların metin ve seçeneklerini kontrol edin. Yanlış şifreyle içerik açılmamalı, doğru şifreyle aynı aktarım tekrar denenebilmeli. **Paylaşıma dön** ile diğer materyal türünü de deneyin.

Bağlantı 90 saniyede kurulamazsa iki tarafta da yeniden deneyin. Başarısız olursa cihaz modellerini, Android sürümlerini, son aşamayı ve varsa Nearby hata numarasını kaydedin. Şifreyi ve ders kodunu kaydetmeyin.

## Ana uygulamaya geçiş

Ana uygulama ve deneme modülünde aşağıdaki izinler sürüm sınırı olmadan tanımlıdır. Eksik olduklarında Nearby sırasıyla 8032 ve 8033 kodlarını döndürür.

```xml
<uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
<uses-permission android:name="android.permission.CHANGE_WIFI_STATE" />
```

## Kapsam

`P2P_POINT_TO_POINT` ile tek bir şifreli ders notu (`TT1E-S`) veya soru paketi (`TT1E-Q`) gönderilir. `frontend/packet.js` şifreler ve alıcıda içeriği doğrular. Sınıf şifresi ve cevap anahtarı aktarılmaz. Tek BYTES aktarımının sınırı 32 KiB'dir. Öğrencinin seçimleri bu ekranda kalır, puanlanmaz ve öğretmene geri gitmez. Uygulama uçak modunu ve doğrulanmış internet bağlantısı olmadığını başlangıçta ve aktarım sonunda denetler.

## Android testleri

Ekran klavyesi açık bir test cihazıyla Android dizininde `./gradlew -PnearbyProbe :nearby-probe:connectedDebugAndroidTest` çalıştırın. Klavye testi WebView altı ile klavye üstü arasındaki mesafeyi ölçer. Materyal testi WebView ve gerçek şifreleme kodunu kullanır, radyo bağlantısını yerel olarak taklit eder. Fiziksel aktarım için iki cihazda yukarıdaki adımları ayrıca uygulayın.
