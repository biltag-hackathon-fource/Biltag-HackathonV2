# Mimari ve Teknik Kararlar (`decisions.md`)

Bu belge, **Tek Tahta, Farklı Öğrenme** projesinin Adım 1 (Backend) mimarisinde alınan temel teknik kararları ve gerekçelerini özetler.

---

## Karar 1: Sıfır Dış Bağımlılık (Node.js 24 Yerleşik Modülleri)
- **Karar**: HTTP sunucusu (`node:http`), veritabanı (`node:sqlite` `DatabaseSync`), kriptografik oturum imzalama (`node:crypto`), dosya sistemi (`node:fs`, `node:path`) ve test koşucusu (`node:test`, `node:assert/strict`) için yalnızca Node 24 yerleşik modülleri kullanılır.
- **Gerekçe**: Hackathon ve okul içi ağ ortamlarında kurulum/derleme kırılganlığını ortadan kaldırır, soğuk başlatmayı hızlandırır, tedarik zinciri riskini sıfırlar ve mevcut kod tabanının (`package.json`) felsefesini korur.

---

## Karar 2: Öğretmen Oturumu ve Yetkilendirme Mekanizması
- **Karar**: Veritabanı şemasındaki `lessons.owner_session` alanı, sunucu tarafında `node:crypto` ile üretilen rastgele bir `UUIDv4` kimliğine bağlanır. Tarayıcıda bu kimlik `tahta_session=<sessionId>.<hmac_sha256_base64url>` biçiminde imzalı ve `HttpOnly; SameSite=Lax; Path=/` özellikli çerez olarak tutulur. Doğrulama `timingSafeEqual` ile sabit zamanda yapılır.
- **Gerekçe**:
  - Şemada kullanıcı/şifre tablosu açmadan "tek tıkla tahta açma" öğretmen deneyimini korur (`001_tek_tahta.sql` tasarım notuyla birebir uyumludur).
  - İmzalı `HttpOnly` çerez sayesinde ne öğrenciler ne de istemci tarafı betikler (XSS) başka bir öğretmenin `owner_session` değerini tahmin edebilir, okuyabilir veya taklit edebilir.
  - Yetki hataları net ayrılır: geçerli öğretmen çerezi yoksa `401 Unauthorized` (`unauthorized`), geçerli çerez var ama ders başka bir oturuma aitse `403 Forbidden` (`forbidden`).
- **Öğrenci Kimliği**: Öğrenci uçları (`/api/lessons/:id/attempts` ve `/api/attempts/:id/submit`) öğretmen çerezi istemez; mevcut veri katmanındaki `(lesson_id, student_no)` benzersizliği ve `student_no <-> name` bağlaması ile korunur.

---

## Karar 3: Tahta Fotoğrafı Doğrulama ve Yükleme Biçimi
- **Karar**: `backend/tahta-image.js` modülü yalnızca `Content-Type` başlığına güvenmez; dosyanın ilk baytlarındaki sihirli imzayı (PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, WebP `RIFF....WEBP`) doğrular ve en fazla **5 MB** (`5_242_880` bayt) kabul eder. `POST /api/board/read` hem ham ikili gövdeyi (`fetch(..., { body: file })`) hem de JSON içinde Base64 / Data URL (`{ image }`) biçimini destekler.
- **Gerekçe**: Dış `multipart/form-data` ayrıştırıcısına ihtiyaç duymadan hem yalın tarayıcı `fetch` çağrılarını hem de kamera/canvas `toDataURL()` çıktılarını tek doğrulama hattından geçirir; SVG/HTML yüklemeleriyle oluşabilecek XSS riskini ve bellek şişmesini akış sırasında bayt sınırı koyarak engeller.

---

## Karar 4: "Detayları Göster" Öğrenci Bazlı İnceleme ve Veri Gizliliği
- **Karar**:
  - Öğretmenin kendi konu/derslerini seçebilmesi için `GET /api/lessons` ve `GET /api/lessons/:id` uçları eklendi.
  - Genel sınıf özeti (`GET /api/lessons/:id/summary`) mevcut `getSummary` çıktısını korurken, "Detayları göster" özelliği için hem sınıf genelindeki tüm teslimlerin soru/kazanım dökümünü veren `GET /api/lessons/:id/students` hem de tekil öğrenci incelemesini veren `GET /api/lessons/:id/students/:studentNo` uçları tanımlandı.
  - Detay çıktısı (`StudentDetail`); öğrenci no, ad soyad, seçilen düzey, puan/toplam, teslim zamanı, her soru için seçilen şık, bağlı kazanım, doğru/yanlış durumu (`correct`), eksik kazanımlar (`missingObjectives`) ve öğrencinin aldığı destek mesajını (`support`) içerir.
- **Gizlilik Sınırı**:
  - Bu uçlar yalnızca dersin sahibi öğretmene (`lesson.owner_session === ownerSession`) açıktır ve yalnızca teslim edilmiş (`submitted_at IS NOT NULL`) denemeleri döner.
  - Cevap anahtarı (`education/support.json` içindeki `answer` şık indeksi ve `serverOnly` nesnesi) `core/assessment.js` dışına çıkarılmaz; öğretmen detay yanıtları dahil **hiçbir HTTP yanıtında** doğru şık indeksi ağ üzerinden gönderilmez.

---

## Karar 5: Hata Kodu -> HTTP Durum Kodu Eşlemesi
- **Karar**: İş ve veri katmanı HTTP bilmez; `TahtaDataError(code)`, `TahtaAiError(code)` ve `TahtaImageError(code)` fırlatır. Yalnızca `backend/tahta-routes.js` bu kodları deterministik HTTP durum kodlarına ve `{ code, error }` düz JSON zarfına çevirir:
  - `400`: `invalid_json`, `invalid_lesson`, `invalid_level`, `invalid_student`, `invalid_answers`, `empty_image`, `invalid_image`
  - `401`: `unauthorized`
  - `403`: `forbidden`
  - `404`: `not_found`
  - `405`: `method_not_allowed`
  - `409`: `not_published`, `incomplete_levels`, `student_mismatch`, `already_published`
  - `413`: `image_too_large`, `payload_too_large`
  - `415`: `unsupported_image_format`, `mime_mismatch`, `unsupported_media_type`
  - `422`: `no_fraction_sum`, `conflicting_sums`, `wrong_result`
  - `500`: `internal_error` (iç hata mesajı ve yığın izi gizlenir)
- **Gerekçe**: Mevcut kod tabanındaki (`database/queries.js` satır 1–2) katman ayrımını birebir sürdürür ve istemci (`frontend/api.js`) ile testlerin `body.code` üzerinden kararlı kontrol yapmasını sağlar.

---

## Karar 6: Dosya Sınırları ve Çakışmasız Görev Dağılımı (`[Neon]` / `[Sonnet]`)
- **Karar**: Yeni dosya icat edilmeden mevcut proje iskeleti korunur ve her dosya tek bir işçi etiketine atanır:
  - `[Neon]`: `backend/tahta-image.js`, `tests/tahta-image.test.js`, `backend/server.js` (format/boyut doğrulama, HTTP sunucu sarmalayıcısı ve güvenli statik dosya sunumu).
  - `[Sonnet]`: `database/queries.js`, `tests/database.test.js`, `backend/tahta-routes.js`, `tests/tahta-routes.test.js` (oturum kriptografisi, yetkilendirme, öğrenci bazlı detay sorguları, veri sızıntısı önleme ve uçtan uca güvenlik/akış testleri).
- **Gerekçe**: Aynı dosyaya iki farklı ajanın dokunmasını yapısal olarak imkânsız kılar; birleştirme çakışmalarını sıfırlar ve güvenlik/gizlilik açısından hassas sınırları tek merkezde toplar.

---

## Karar 7: Taslak Düzenleme (`PATCH /api/lessons/:id`) ve Herkese Açık Ders Bilgisi (`GET /api/lessons/:id/public`)
- **Karar**:
  - Öğretmenin yayımlama öncesinde AI veya örnek tarafından üretilen taslak metni ve üç düzey anlatımını düzenleyebilmesi için yalnızca ders sahibine açık `PATCH /api/lessons/:id` (`updateLesson`) eklendi. Ders yayımlandıktan (`status === 'published'`) sonra öğrenci denemeleriyle tutarsızlık oluşmaması için düzenleme `409 Conflict` (`already_published`) ile kilitlenir.
  - Öğrenci giriş ekranının (`/ogrenci.html`) deneme açmadan önce dersin varlığını, başlığını ve yayımlanma durumunu kontrol edebilmesi için oturum gerektirmeyen `GET /api/lessons/:id/public` (`getPublicLesson`) tanımlandı; yanıt kesin olarak `{ id, title, status }` üçlüsüyle sınırlandı.
- **Gerekçe**: Öğretmene insan-onaylı düzenleme esnekliği sağlarken yayımlanmış derslerin bütünlüğünü korur; öğrenci ekranına ise `owner_session`, `levels` (materyal metinleri), tam `approved_text`, cevap anahtarı veya öğrenci listesi sızdırmadan güvenli ön kontrol imkânı verir.

---

## Karar 8: Yerel CPU AI Çıkarımı Zaman Aşımı (`requestTimeout = 0`), Sağlık Ucu ve 12 Saat Oturum Ömrü
- **Karar**:
  - `backend/server.js` içinde `server.requestTimeout = 0`, `server.headersTimeout = 60_000` ve `server.keepAliveTimeout = 65_000` açıkça ayarlanır.
  - Öğretmen oturum çerezine `Max-Age=43200` (12 saat) eklenir (`DELETE /api/session` için `Max-Age=0` korunur).
  - Sunucu ve SQLite canlılığını doğrulamak için `SELECT 1` sorgusu yapan `GET /api/health` (`200 { ok: true }` / hata durumunda sızıntısız `503 { ok: false }`) eklendi.
- **Gerekçe**: Donanım hızlandırmasız okul/demo bilgisayarlarında 40+ saniye sürebilen yerel model çıkarımlarında HTTP bağlantısının zaman aşımıyla düşmesini önler; 12 saatlik `Max-Age` ise ders/demo günü boyunca tarayıcı kapatılıp açılsa dahi öğretmenin ders sahipliğini kaybetmemesini sağlar.
