# Tek Tahta ile internetsiz paylaşım

Her iki telefona da **Tek Tahta** (`org.tektahta.app`, sürüm 1.2) kurulur. Ayrı bir deneme uygulaması gerekmez. Google Play Hizmetleri bulunan iki Android telefonda Bluetooth ve Wi-Fi açık olmalı. Aynı ağa katılmak, internet paylaşımını açmak veya uçak modunu kullanmak gerekmez.

## Ders gönderme

1. Öğretmen Tahtası'nda bir işlem yazıp **Cihazda Oluştur** seçin. Üç anlatımı düzenleyebilirsiniz.
2. **İnternetsiz materyal gönder** düğmesiyle paylaşım ekranını açın. Hazır anlatımlardan birini seçip önizleyin. Ayrıca ders oluşturmadan kendi notunuzu yazabilir veya **Soru** seçeneğiyle 2–4 seçenekli sorular hazırlayabilirsiniz.
3. Bir ders şifresi girip gönderin. Şifreyi öğrenciye ayrıca söyleyin.
4. Öğrenci Ekranı'nda **Materyali bul** seçin. İstenen Android izinlerini verin. İki cihazda da aynı eşleştirme numarasını görürseniz bağlantıyı onaylayın.
5. Öğrenci ders şifresini girip **Materyali aç** seçer. Şifreli paket cihazda saklanır. **Çevrimdışı Paketlere Dön** ile kayıtlı paketi yeniden açabilirsiniz.

Her aktarım bir öğrenciye tek bir şifreli not veya soru paketi gönderir. Paket boyutu en fazla 32 KiB olabilir. Soru hazırlarken her sorunun doğru seçeneğini işaretleyin; isterseniz yanlış yapana gösterilecek kısa bir açıklama yazın. Doğru seçenek ve açıklama yalnızca şifreli pakette, ders şifresiyle birlikte öğrenciye ulaşır.

Öğrenci soruları internetsiz çözer, adını ve numarasını yazıp gönderir. Puan cihazda hesaplanır ve sonuç cihazda saklanır. Bağlantı gelince (uygulama açılışında, internet geri geldiğinde ve her 30 saniyede) sonuç öğretmenin sunucusuna otomatik gider; öğretmen ekranındaki **Gelen Çevrimdışı Sonuçlar** bölümünde görünür. Her yanlış için öğrencinin **Bilgi Kartlarım** bölümünde bir kart oluşur; aynı soru tekrar yanlış olursa kart çoğalmaz, sayacı artar. İlk prototip tek öğretmen ve tek öğrenci içindir; çok öğrencili eşzamanlı gönderim sonraya bırakıldı. Çevrimiçi sınavlar ve sınıf raporu mevcut sunucuyu kullanır.

## Android derlemesi

Depo kökünde bağımlılıklar kurulduktan sonra Windows'ta şu komutları çalıştırın.

```powershell
.\node_modules\.bin\cap.cmd copy android
cd android
.\gradlew.bat :app:assembleDebug
```

APK `android/app/build/outputs/apk/debug/app-debug.apk` yolunda oluşur. İmzalı dağıtım için projenin mevcut imzalama yapılandırmasıyla `:app:assembleRelease` kullanılır. Varsayılan derleme yalnızca ana uygulamayı üretir.

## Doğrulama

- Test cihazında uçak modunu açın ve ekran klavyesini etkinleştirin. Android dizininde `.\gradlew.bat :app:connectedDebugAndroidTest` ile öğretmen ve öğrenci akışlarını sınayın. Testler şifreli paketin taşınmasını yerel olarak taklit eder.
- Gerçek aktarım için iki telefonda uçak modunu açın, Bluetooth ve Wi-Fi'yi yeniden etkinleştirin. Bir ağa bağlanmadan yukarıdaki adımları izleyin. Not ve soru paketlerini ayrı ayrı gönderin. İki ekranda kontrol değerini karşılaştırın. Yanlış şifrenin reddedildiğini ve doğru şifreyle öğretmenin hazırladığı içeriğin açıldığını doğrulayın.
- Web ve iOS'ta Nearby düğmeleri gösterilmez. Mevcut ağ ve elle paket açma seçenekleri korunur.
