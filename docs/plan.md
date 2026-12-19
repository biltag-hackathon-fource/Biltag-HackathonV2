# Adım 1 Backend Uygulama Planı — Tek Tahta, Farklı Öğrenme

## 1. MVP Kapsamı ve Hedef

Bu plan, **Tek Tahta, Farklı Öğrenme** uygulamasının **Adım 1 (Backend)** kapsamını tanımlar. Mevcut veri katmanı (`database/`), puanlama çekirdeği (`core/assessment.js`), yapay zekâ/doğrulama modülü (`backend/tahta-ai.js`) ve çalışan **47 birim testi** hiç kırılmadan HTTP API, görsel doğrulama, öğretmen oturumu, konu/ders listeleme, öğrenci bazlı detaylı inceleme ("Detayları göster") ve statik dosya sunumu ile birleştirilecektir.

### Kapsam İçi
- **Sıfır dış bağımlılık**: Yalnızca Node.js 24 yerleşik modülleri (`node:http`, `node:sqlite`, `node:crypto`, `node:fs`, `node:path`, `node:url`, `node:test`, `node:assert/strict`) kullanılır. `package.json` içine hiçbir dış paket eklenmez.
- **Tahta fotoğrafı doğrulama (`backend/tahta-image.js`)**: PNG, JPEG ve WebP sihirli bayt (magic bytes) kontrolü, 5 MB boyut sınırı, MIME uyuşmazlığı denetimi, ham ikili (`Buffer`/`Uint8Array`) ve Base64 / Data URL çözme desteği.
- **Veritabanı ek sorguları (`database/queries.js`)**: Mevcut şemayı (`001_tek_tahta.sql`) ve mevcut fonksiyon imzalarını değiştirmeden öğretmenin kendi konu/ders listesini çekmesi (`listLessons`), tekil ders detayı (`getLesson`) ve "Detayları göster" için öğrenci bazlı soru/kazanım/destek incelemesi (`getStudentDetails`, `getStudentDetail`).
- **HTTP API katmanı (`backend/tahta-routes.js`)**: HMAC-SHA256 imzalı `HttpOnly` çerez tabanlı öğretmen oturumu, tahta okuma, ders oluşturma, hazır örnek ders yükleme, ders yayımlama, öğrenci deneme açma (`studentNo` + `name` + `level`), cevap teslimi, genel sınıf özeti ve öğrenci bazlı detaylı inceleme uçları.
- **HTTP sunucusu (`backend/server.js`)**: `node:http` sunucusu, SQLite bağlantı yaşam döngüsü, `/api/*` yönlendirmesi ve `frontend/` dizini için güvenli (path-traversal korumalı) statik dosya sunumu.
- **Testler**: `tests/database.test.js` (ek sorgu testleri), `tests/tahta-image.test.js` ve `tests/tahta-routes.test.js`.

### Kapsam Dışı (Dokunulmayacaklar)
- `frontend/` altındaki hiçbir dosyaya bu fazda dokunulmaz.
- `core/assessment.js`, `education/questions.json`, `education/support.json`, `docs/tek-tahta.json`, `database/migrations/001_tek_tahta.sql`, `database/store.js`, `database/seed.js` ve `backend/tahta-ai.js` değiştirilmez.
- `package.json` bağımlılıkları değiştirilmez.

---

## 2. Dosya ve Modül Sınırları

| Dosya | Durum | Sorumluluk | Sahip Etiketi |
| --- | --- | --- | --- |
| `backend/tahta-image.js` | Yeni içerik (boş dosya) | Görsel boyut, magic bytes (PNG/JPEG/WebP), MIME eşleşmesi ve Base64/Data URL doğrulama (`TahtaImageError`). | `[Neon]` |
| `tests/tahta-image.test.js` | Yeni içerik (boş dosya) | `tahta-image.js` için geçerli/geçersiz format, boyut aşımı, MIME uyuşmazlığı ve Base64 testleri. | `[Neon]` |
| `database/queries.js` | Genişletme | Mevcut 5 sorguyu bozmadan `listLessons`, `getLesson`, `getStudentDetails`, `getStudentDetail` eklenmesi. | `[Sonnet]` |
| `tests/database.test.js` | Genişletme | Mevcut testlere dokunmadan yeni ders listeleme ve öğrenci detay/gizlilik testlerinin eklenmesi. | `[Sonnet]` |
| `backend/tahta-routes.js` | Yeni içerik (boş dosya) | HMAC imzalı öğretmen oturumu, yetkilendirme, gövde okuma limitleri, tüm `/api/*` uçları ve hata eşlemesi. | `[Sonnet]` |
| `backend/server.js` | Yeni içerik (boş dosya) | `createAppServer` fabrikası, SQLite açılış/kapanış yönetimi, `/api/*` delege etme ve `frontend/` statik sunumu. | `[Neon]` |
| `tests/tahta-routes.test.js` | Yeni içerik (boş dosya) | Gerçek `node:http` üzerinden uçtan uca API, oturum güvenliği, yetkilendirme, veri gizliliği ve statik sunum testleri. | `[Sonnet]` |

> **Çakışma Yasağı Garantisi:** Yukarıdaki tabloda görüldüğü üzere **her dosyanın tek bir sahibi vardır**. `[Neon]` ve `[Sonnet]` hiçbir dalgada aynı dosyayı düzenlemez. Modüller arası entegrasyon aşağıdaki kesin fonksiyon sözleşmeleri üzerinden yapılır.

---

## 3. Modüller Arası Kesin Arayüz Sözleşmeleri

### 3.1. `backend/tahta-image.js` Sözleşmesi (`[Neon]`)
- `export const MAX_IMAGE_BYTES = 5 * 1024 * 1024` (`5_242_880` bayt)
- `export const SUPPORTED_MIME_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp'])`
- `export class TahtaImageError extends Error` (`name = 'TahtaImageError'`, `this.code = code`)
- `export function detectMimeType(bytes)`:
  - `bytes` (`Buffer | Uint8Array`) başındaki sihirli baytlara bakar:
    - PNG: `89 50 4E 47 0D 0A 1A 0A` (en az 8 bayt) -> `'image/png'`
    - JPEG: `FF D8 FF` (en az 3 bayt) -> `'image/jpeg'`
    - WebP: `0..3` baytları `'RIFF'` ve `8..11` baytları `'WEBP'` (en az 12 bayt) -> `'image/webp'`
    - Eşleşme yoksa `null` döner.
- `export function validateImage(bytes, { declaredMimeType = null, maxBytes = MAX_IMAGE_BYTES } = {})`:
  - `!(bytes instanceof Uint8Array)` -> `TahtaImageError('invalid_image')`
  - `bytes.byteLength === 0` -> `TahtaImageError('empty_image')`
  - `bytes.byteLength > maxBytes` -> `TahtaImageError('image_too_large')`
  - `detectMimeType(bytes)` `null` dönerse -> `TahtaImageError('unsupported_image_format')`
  - `declaredMimeType` dolu bir dizgeyse (`;...` parametreleri atılır, küçük harfe çevrilir, `'image/jpg'` -> `'image/jpeg'` normalize edilir; `'application/octet-stream'` yoksayılır): tespit edilen `mimeType` ile eşleşmiyorsa -> `TahtaImageError('mime_mismatch')`
  - Dönüş: `{ bytes: Buffer, mimeType: string, byteLength: number }` (`tahta-ai.js` içindeki `readBoard({ bytes, mimeType })` ile doğrudan uyumlu).
- `export function decodeBase64Image(input, { declaredMimeType = null, maxBytes = MAX_IMAGE_BYTES } = {})`:
  - `typeof input !== 'string'` -> `TahtaImageError('invalid_image')`
  - Boş dizge -> `TahtaImageError('empty_image')`
  - `data:<mime>;base64,<payload>` biçimindeyse `<mime>` bilgisini ayıklar (`;base64,` içermeyen `data:` URL'lerinde `invalid_image`). Hem `declaredMimeType` hem Data URL MIME verilmiş ve normalize değerleri farklıysa `mime_mismatch`.
  - Çözülecek tahmini bayt uzunluğu `maxBytes` üstündeyse tampon ayırmadan `image_too_large` fırlatır.
  - Geçersiz Base64 karakteri veya 4'ün katı olmayan uzunlukta (boşluklar temizlendikten sonra) `invalid_image` fırlatır.
  - Çözülen `Buffer` üzerinde `validateImage(...)` çağırıp sonucunu döner.

### 3.2. `database/queries.js` Ek Sorgu Sözleşmeleri (`[Sonnet]`)
Mevcut dışa aktarımlar (`LEVELS`, `TahtaDataError`, `createLesson`, `publishLesson`, `openAttempt`, `submitAttempt`, `getSummary`) **olduğu gibi korunur**. Eklenen dışa aktarımlar:

1. `export function listLessons(db, { ownerSession })`:
   - `ownerSession` boş/geçersizse `TahtaDataError('forbidden')`.
   - Yalnızca `owner_session = ownerSession` olan dersleri `created_at DESC, rowid DESC` sırasıyla döner.
   - Dönüş: `Array<{ id, title, text, source, status, createdAt, publishedAt, completed }>`
     - `title`: `approved_text` ilk dolu satırının kırpılmış hali (80 karakteri aşarsa ilk 79 karakter + `'…'`).
     - `completed`: ilgili derste `submitted_at IS NOT NULL` olan deneme sayısı (`Number`).
     - `owner_session` alanı çıktıya **eklenmez**.
2. `export function getLesson(db, { lessonId, ownerSession })`:
   - Ders yoksa `not_found`; `ownerSession` boşsa veya `lesson.owner_session !== ownerSession` ise `forbidden`.
   - Dönüş: `{ id, text, levels, source, status, createdAt, publishedAt, completed }`.
3. `export function getStudentDetails(db, { lessonId, ownerSession })`:
   - Ders yoksa `not_found`; `lesson.owner_session !== ownerSession` ise `forbidden`.
   - Yalnızca teslim edilmiş (`submitted_at IS NOT NULL`) denemeleri `CAST(a.student_no AS INTEGER), a.student_no` sırasıyla döner.
   - Dönüş: `{ lessonId, completed: students.length, students: StudentDetail[] }`.
4. `export function getStudentDetail(db, { lessonId, studentNo, ownerSession })`:
   - Ders yoksa `not_found`; `lesson.owner_session !== ownerSession` ise `forbidden`.
   - `studentNo` formatı geçersizse (`!/^[0-9]{1,12}$/`) `invalid_student`.
   - Bu derste bu öğrenciye ait teslim edilmiş (`submitted_at IS NOT NULL`) deneme yoksa `not_found`.
   - Dönüş: `StudentDetail`.

#### `StudentDetail` Veri Şeması (Gizlilik Korumalı)
```json
{
  "studentNo": "1002",
  "name": "Deneme Öğrenci 1002",
  "level": "advanced",
  "score": 2,
  "total": 3,
  "submittedAt": "2026-12-19T19:30:00.000Z",
  "questions": [
    {
      "questionId": "q1",
      "text": "1/3 ve 1/6 için en küçük ortak payda kaçtır?",
      "selectedIndex": 1,
      "selectedChoice": "6",
      "objective": { "id": "common", "label": "Ortak payda seçme" },
      "correct": true
    }
  ],
  "missingObjectives": [
    { "id": "equivalent", "label": "Eşdeğer kesir oluşturma" }
  ],
  "support": {
    "questionId": "q2",
    "text": "Payı ve paydayı aynı sayıyla çarp. Örneğin 1/3 = (1 × 2)/(3 × 2) = 2/6."
  }
}
```
- **Gizlilik kuralı**: `education/support.json` doğrudan `queries.js` içine import edilmez; sorular `publicQuestions()`, kazanım etiketleri `objectives()`, destek metni `assess(answers).support` ve doğru/yanlış durumu `attempt_results` üzerinden kurulur. Hiçbir HTTP yanıtında `answer` (doğru şık indeksi) veya `serverOnly` alanı yer almaz.

### 3.3. `backend/tahta-routes.js` Sözleşmesi (`[Sonnet]`)
- `export const SESSION_COOKIE_NAME = 'tahta_session'`
- `export function createApiHandler({ db, sessionSecret, ai } = {})`
  - `db`: `DatabaseSync` örneği (zorunlu).
  - `sessionSecret`: oturum imzalama anahtarı (varsayılan: `process.env.TAHTA_SESSION_SECRET || randomBytes(32)`).
  - `ai`: `{ readBoard, generateLevels }` (varsayılan: `./tahta-ai.js` dışa aktarımları; testlerde enjekte edilebilir).
  - Dönüş: `async (req, res) => Promise<boolean>`
    - İstek yolu `/api` veya `/api/...` değilse `res`'e dokunmadan `false` döner.
    - `/api` veya `/api/...` ise yanıtı yazar ve `true` döner.

### 3.4. `backend/server.js` Sözleşmesi (`[Neon]`)
- `export function createAppServer({ db, dbPath, sessionSecret, frontendDir, ai } = {})`
  - `db` verilmemişse `openDatabase(dbPath ?? process.env.TAHTA_DB_PATH ?? './tahta.db')` ile açar ve sunucu kapandığında (`server.on('close', ...)`) veritabanını kapatır (`db` dışarıdan enjekte edildiyse kapatma sorumluluğu çağırandadır).
  - `createApiHandler({ db: database, sessionSecret, ai })` ile önce `/api` yollarını işler.
  - API dışı `GET` ve `HEAD` isteklerinde `frontend/` dizininden statik dosya sunar (`/` -> `/index.html`, uzantısız yollarda `.html` karşılığı varsa sunar, `..` ve `.` gizli dosya geçişlerini engeller).
  - `http.Server` örneğini döner (`server.db = database` referansıyla).
- Doğrudan `node backend/server.js` ile çalıştırıldığında `PORT` (varsayılan `3000`) ve `HOST` (varsayılan `'0.0.0.0'`) üzerinde dinlemeye başlar; testlerde import edildiğinde port açmaz.

---

## 4. HTTP API Uçları

Tüm API yanıtları `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store` ve `X-Content-Type-Options: nosniff` başlıklarıyla döner.

### Hata Yanıt Zarfı
Tüm hatalar düz ve tutarlı JSON biçimindedir:
```json
{
  "code": "forbidden",
  "error": "Bu işlem için yetkiniz yok."
}
```

### Uç Tablosu

| Metot | Yol | Yetki | İstek Gövdesi | Başarılı Yanıt | Olası Hata Kodları (HTTP) |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/session` | Herkese açık | — | `200 { active: boolean }` | `405` |
| `POST` | `/api/session` | Herkese açık | — | Yeni oturumsa `201 { active: true }` + `Set-Cookie`; geçerli oturum varsa `200 { active: true }` | `405` |
| `DELETE` | `/api/session` | Herkese açık | — | `200 { active: false }` + çerez sıfırlama (`Max-Age=0`) | `405` |
| `POST` | `/api/board/read` | Öğretmen çerezi | Ham görsel (`image/png`, `image/jpeg`, `image/webp`, `application/octet-stream`) **veya** JSON `{ image: "<base64\|dataURL>", mimeType?: string }` | `200 { text: string, needsReview: boolean, mimeType: string, byteLength: number }` | `400` (`empty_image`, `invalid_image`, `invalid_json`), `401` (`unauthorized`), `413` (`image_too_large`, `payload_too_large`), `415` (`unsupported_image_format`, `mime_mismatch`, `unsupported_media_type`) |
| `GET` | `/api/lessons` | Öğretmen çerezi | — | `200 { lessons: Array<{ id, title, text, source, status, createdAt, publishedAt, completed }> }` | `401` (`unauthorized`) |
| `POST` | `/api/lessons` | Öğretmen çerezi | `{ text: string, levels?: { basic, standard, advanced } }` (`levels` verilmezse `generateLevels(text)` çağrılır) | `201 { id, text, levels, source, status: 'draft' }` | `400` (`invalid_json`, `invalid_lesson`), `401` (`unauthorized`), `413` (`payload_too_large`), `422` (`no_fraction_sum`, `conflicting_sums`, `wrong_result`) |
| `POST` | `/api/lessons/sample` | Öğretmen çerezi | — (veya `{}`) | `201 { id, text, levels, source: 'sample', status: 'published' }` | `401` (`unauthorized`) |
| `GET` | `/api/lessons/:id` | Öğretmen (Ders sahibi) | — | `200 { id, text, levels, source, status, createdAt, publishedAt, completed }` | `401` (`unauthorized`), `403` (`forbidden`), `404` (`not_found`) |
| `POST` | `/api/lessons/:id/publish` | Öğretmen (Ders sahibi) | — (veya `{}`) | `200 { id, status: 'published', levels: ['basic', 'standard', 'advanced'] }` | `401` (`unauthorized`), `403` (`forbidden`), `404` (`not_found`), `409` (`incomplete_levels`) |
| `POST` | `/api/lessons/:id/attempts` | Öğrenci (Açık) | `{ studentNo: string, name: string, level: 'basic'\|'standard'\|'advanced' }` | `200 { attemptId, level, material, questions, result }` | `400` (`invalid_json`, `invalid_level`, `invalid_student`), `404` (`not_found`), `409` (`not_published`, `student_mismatch`) |
| `POST` | `/api/attempts/:id/submit` | Öğrenci (Açık) | `{ studentNo: string, answers: { q1: number, q2: number, q3: number } }` | `200 { score, total, support }` | `400` (`invalid_json`, `invalid_answers`), `403` (`forbidden`), `404` (`not_found`) |
| `GET` | `/api/lessons/:id/summary` | Öğretmen (Ders sahibi) | — | `200 { completed, objectives, students, recommendation, message }` | `401` (`unauthorized`), `403` (`forbidden`), `404` (`not_found`) |
| `GET` | `/api/lessons/:id/students` | Öğretmen (Ders sahibi) | — | `200 { lessonId, completed, students: StudentDetail[] }` ("Detayları göster" toplu görünüm) | `401` (`unauthorized`), `403` (`forbidden`), `404` (`not_found`) |
| `GET` | `/api/lessons/:id/students/:studentNo` | Öğretmen (Ders sahibi) | — | `200 StudentDetail` ("Detayları göster" tekil öğrenci incelemesi) | `400` (`invalid_student`), `401` (`unauthorized`), `403` (`forbidden`), `404` (`not_found`) |

> **Yönlendirme Notu:** Statik `/api/lessons/sample` rotası, dinamik `/api/lessons/:id` rotasından **önce** eşleştirilir. Bilinmeyen `/api/*` yolları `404 { code: 'not_found', error: '...' }`, tanımlı bir yolda desteklenmeyen HTTP metotları `405 { code: 'method_not_allowed', error: '...' }` döner.

---

## 5. Hata Kodu -> HTTP Durum Kodu Eşlemesi

| Hata Kodu (`err.code`) | Kaynak | HTTP Durumu |
| --- | --- | --- |
| `invalid_json`, `invalid_lesson`, `invalid_level`, `invalid_student`, `invalid_answers`, `empty_image`, `invalid_image` | İstek ayrıştırıcı / `TahtaDataError` / `TahtaImageError` | `400 Bad Request` |
| `unauthorized` | Oturum katmanı (eksik/geçersiz imzalı çerez) | `401 Unauthorized` |
| `forbidden` | `TahtaDataError` (farklı öğretmen oturumu veya yanlış `studentNo`) | `403 Forbidden` |
| `not_found` | `TahtaDataError` / Eşleşmeyen rota | `404 Not Found` |
| `method_not_allowed` | Rota katmanı | `405 Method Not Allowed` |
| `not_published`, `incomplete_levels`, `student_mismatch`, `already_published` | `TahtaDataError` | `409 Conflict` |
| `image_too_large`, `payload_too_large` | `TahtaImageError` / Gövde okuyucu | `413 Payload Too Large` |
| `unsupported_image_format`, `mime_mismatch`, `unsupported_media_type` | `TahtaImageError` / İçerik tipi kontrolü | `415 Unsupported Media Type` |
| `no_fraction_sum`, `conflicting_sums`, `wrong_result` | `TahtaAiError` | `422 Unprocessable Entity` |
| `internal_error` | Beklenmeyen hatalar (iç detay sızdırılmaz) | `500 Internal Server Error` |

---

## 6. Görev Listesi ve Yürütme Sırası (Dalga Planı)

### Dalga 1 — Paralel Temel Katmanlar (Dosya Çakışması: Yok)

#### Görev 1 `[Neon]` — Tahta Görseli Doğrulama Modülü ve Birim Testleri
- **Dosyalar**: `backend/tahta-image.js`, `tests/tahta-image.test.js`
- **Bağımlılık**: Yok.
- **Yapılacaklar**:
  1. `backend/tahta-image.js` içinde `TahtaImageError`, `MAX_IMAGE_BYTES` (5 MB), `SUPPORTED_MIME_TYPES`, `detectMimeType`, `validateImage` ve `decodeBase64Image` fonksiyonlarını Bölüm 3.1 sözleşmesine birebir uygun olarak uygula.
  2. `tests/tahta-image.test.js` içinde geçerli PNG/JPEG/WebP başlıkları, boş tampon (`empty_image`), 5 MB+ görsel (`image_too_large`), sahte/desteklenmeyen formatlar — ör. SVG/HTML/PDF/GIF (`unsupported_image_format`), yanlış beyan edilen MIME (`mime_mismatch`), geçerli/bozuk Data URL ve Base64 senaryolarını test et.

#### Görev 2 `[Sonnet]` — Ders Listeleme ve Öğrenci Bazlı Detay Sorguları (Yetkilendirme & Veri Gizliliği)
- **Dosyalar**: `database/queries.js`, `tests/database.test.js`
- **Bağımlılık**: Yok (Görev 1 ile paralel çalışabilir).
- **Yapılacaklar**:
  1. `database/queries.js` içindeki mevcut fonksiyonları ve davranışlarını hiç değiştirmeden Bölüm 3.2'deki `listLessons`, `getLesson`, `getStudentDetails` ve `getStudentDetail` fonksiyonlarını ekle.
  2. Öğretmen sahipliği (`lesson.owner_session === ownerSession`) kontrolünü tüm yeni sorgularda zorunlu kıl; farklı oturumda `forbidden`, olmayan derste `not_found` fırlat.
  3. `StudentDetail` çıktısında yalnızca teslim edilmiş (`submitted_at IS NOT NULL`) denemelerin yer aldığını, öğrencinin seçtiği şık metni/indeksi, soru bazlı kazanım doğru-yanlış durumu, eksik kazanımlar (`missingObjectives`) ve destek metninin (`support`) doğru hesaplandığını, hiçbir çıktıda `answer` ve `serverOnly` kelimelerinin sızmadığını `tests/database.test.js` sonuna ekleyeceğin testlerle doğrula.

---

### Dalga 2 — HTTP API ve Sunucu Katmanı (Dalga 1 Tamamlandıktan Sonra, Paralel Çalışabilir)

#### Görev 3 `[Sonnet]` — Oturum Yönetimi, Yetkilendirme ve HTTP API Rotaları
- **Dosyalar**: `backend/tahta-routes.js`
- **Bağımlılık**: Görev 1 ve Görev 2 tamamlanmış olmalı.
- **Yapılacaklar**:
  1. `node:crypto` (`randomUUID`, `randomBytes`, `createHmac`, `timingSafeEqual`) kullanarak `tahta_session=<uuid>.<base64url_hmac>` imzalı çerez üretimi, sabit zamanlı imza doğrulaması ve `HttpOnly; SameSite=Lax; Path=/` çerez başlıklarını uygula.
  2. Akış (stream) sırasında bayt sayacıyla çalışan güvenli gövde okuyucular yaz: standart JSON uçları için `64 KB`, `/api/board/read` JSON Base64 gövdesi için `8 MB`, ham ikili görsel gövdesi için `MAX_IMAGE_BYTES` (`5 MB`) sınırı uygula; aşım anında akışı durdurup `413` döndür.
  3. Bölüm 4'teki 14 API ucunu ve Bölüm 5'teki hata kodu -> HTTP durum kodu eşlemesini eksiksiz uygula.
  4. Beklenmeyen hatalarda istemciye stack trace veya iç SQLite mesajı sızdırmadan `500 { code: 'internal_error', error: 'Sunucu hatası oluştu.' }` döndür.

#### Görev 4 `[Neon]` — `node:http` Sunucusu ve Güvenli Statik Dosya Sunumu
- **Dosyalar**: `backend/server.js`
- **Bağımlılık**: Bölüm 3.3'teki `createApiHandler` sözleşmesini kullanır (Görev 3 ile farklı dosyada olduğu için Dalga 2'de paralel yazılabilir, entegrasyon Dalga 3 öncesi doğrulanır).
- **Yapılacaklar**:
  1. `createAppServer({ db, dbPath, sessionSecret, frontendDir, ai })` fonksiyonunu uygula; `/api` ve `/api/*` isteklerini `createApiHandler`'a delege et.
  2. `frontend/` dizini için `GET` ve `HEAD` statik dosya sunucusunu yaz: `/` -> `/index.html`, uzantısız yollarda `.html` eşleşmesi, MIME tablosu (`.html`, `.js`, `.mjs`, `.css`, `.json`, `.svg`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.ico`, `.webmanifest`), bozuk URI (`%`) kontrolü, `path.resolve` + `path.relative` ile dizin dışına çıkma (`..`) ve gizli dosya (`.`) engeli.
  3. Doğrudan çalıştırma (`node backend/server.js`) korumasını ve `SIGINT`/`SIGTERM` temiz kapanışını ekle.

---

### Dalga 3 — Uçtan Uca Doğrulama (Dalga 2 Tamamlandıktan Sonra)

#### Görev 5 `[Sonnet]` — Kritik HTTP Akış, Yetkilendirme ve Gizlilik Testleri
- **Dosyalar**: `tests/tahta-routes.test.js`
- **Bağımlılık**: Görev 3 ve Görev 4 tamamlanmış olmalı.
- **Yapılacaklar**:
  1. Bellek içi SQLite (`openDatabase(':memory:')`) ve geçici port (`server.listen(0)`) üzerinde gerçek HTTP istekleriyle (`fetch`) tüm yaşam döngüsünü test et:
     - Öğretmen oturumu açma/kontrol/silme ve sahte/tahrif edilmiş çerezle `401` reddi.
     - Tahta görseli okuma (ham PNG/JPEG/WebP ve Base64 Data URL kabulü; boş, 5 MB+, yanlış MIME ve desteklenmeyen format reddi).
     - Ders oluşturma (`POST /api/lessons`), geçersiz kesir metni (`422`), hazır örnek yükleme (`POST /api/lessons/sample`), ders yayımlama (`POST /api/lessons/:id/publish`).
     - Konu/ders listesi (`GET /api/lessons`) ve tekil ders (`GET /api/lessons/:id`) — oturum izolasyonu (Öğretmen A'nın derslerini Öğretmen B göremez / `403` alır).
     - Öğrenci deneme açma (`studentNo` + `name` + `level`), yenilemede aynı denemenin gelmesi, numara-isim çakışması (`409 student_mismatch`), cevap teslimi ve çift teslim idempotentliği.
     - Genel sınıf özeti (`GET /api/lessons/:id/summary`) ve "Detayları göster" öğrenci bazlı inceleme (`GET /api/lessons/:id/students` ve `GET /api/lessons/:id/students/:studentNo`) — soru/kazanım doğru-yanlış durumu, eksik kazanım ve destek özeti doğrulaması.
     - **Sızıntı testleri**: Öğrenci uçlarında `answer`, `objective`, `support` (teslim öncesi), `serverOnly`, `correct` sızmaması; öğretmen detay uçlarında dahi `answer` ve `serverOnly` sızmaması; yetkisiz/öğrenci isteklerinin öğretmen özet ve detay uçlarından `401`/`403` ile dönmesi.
     - Statik sunucu: `frontend/index.html` sunumu, olmayan dosyada `404`, path traversal denemesinde `403`/`404`.

---

## 7. Kabul Kriterleri

1. `npm test` çalıştırıldığında mevcut **47 testin tamamı** ve yeni eklenen tüm veritabanı, görsel doğrulama ve HTTP rota testleri **0 hata** ile geçmelidir.
2. `package.json` içinde hiçbir `dependencies` veya `devDependencies` paketi bulunmamalıdır (Node 24 yerleşik modülleri dışında bağımlılık sıfır).
3. Öğretmen oturumu HMAC-SHA256 imzalı `HttpOnly` çerezle korunmalı; istemci tarafından uydurulan veya imzası bozulan çerezler `401 unauthorized` ile reddedilmelidir.
4. Öğretmen kendi konu/ders listesini (`GET /api/lessons`) görebilmeli, seçtiği dersin genel sınıf özetini (`GET /api/lessons/:id/summary`) ve "Detayları göster" öğrenci bazlı detaylı incelemesini (`GET /api/lessons/:id/students`, `GET /api/lessons/:id/students/:studentNo`) yalnızca dersin sahibi ise alabilmelidir (başka öğretmene `403`, oturumsuza `401`).
5. Öğrenci ve öğretmen dahil **hiçbir HTTP yanıtında** cevap anahtarı (`answer` şık indeksi veya `serverOnly` nesnesi) ağ üzerinden dışarı çıkmamalıdır.
6. `frontend/` dizinindeki hiçbir dosyaya dokunulmamış olmalıdır (`git diff frontend/` boş olmalıdır).

---

## 8. Adım 2 — Eksik Uçlar ve Demo Dayanıklılığı

Bu bölüm, mevcut çalışan kodu ve 93 testi hiç kırmadan eklenecek **taslak düzenleme**, **öğrenci karşılama ekranı için hafif genel ders bilgisi**, **sağlık kontrolü**, **12 saatlik öğretmen oturum süresi** ve **40+ sn yerel CPU AI çıkarımı için zaman aşımı sertleştirmesini** tanımlar.

### 8.1. `database/queries.js` Ek Sözleşmeleri (`[Sonnet]`)
Mevcut 9 dışa aktarıma hiç dokunulmadan aşağıdaki 2 sorgu eklenir:

1. `export function updateLesson(db, { lessonId, ownerSession, text, levels })`:
   - **Yetki ve Durum Kontrolleri**:
     - Ders yoksa `TahtaDataError('not_found')` (`404`).
     - `ownerSession` boşsa veya `lesson.owner_session !== ownerSession` ise `TahtaDataError('forbidden')` (`403`).
     - `lesson.status === 'published'` (veya `'draft'` dışında) ise `TahtaDataError('already_published')` (`409`).
   - **Girdi Doğrulama (`invalid_lesson` -> `400`)**:
     - `text === undefined && levels === undefined` ise `TahtaDataError('invalid_lesson')`.
     - `text !== undefined` ise: `typeof text === 'string' && text.trim().length > 0` olmalıdır; aksi halde `TahtaDataError('invalid_lesson')`. Verilmemişse mevcut `lesson.approved_text` korunur.
     - `levels !== undefined` ise: `levels !== null && typeof levels === 'object' && !Array.isArray(levels)` olmalıdır. `LEVELS` (`'basic'`, `'standard'`, `'advanced'`) içinden en az bir anahtar gönderilmiş olmalı ve gönderilen her düzeyin değeri `typeof levels[l] === 'string'` olmalıdır (aksi halde `TahtaDataError('invalid_lesson')`). Gönderilmeyen (`undefined`) düzeyler mevcut `levels_json` içindeki değerini korur (hem tam hem kısmi düzey güncellemesini destekler).
   - **Güncelleme ve Dönüş**:
     - `UPDATE lessons SET approved_text = ?, levels_json = ? WHERE id = ?` sorgusunu çalıştırır (`source` ve `status` korunur).
     - Dönüş: `{ id: lesson.id, text: nextText, levels: nextLevels, source: lesson.source, status: lesson.status }` (`owner_session` çıktıya eklenmez).

2. `export function getPublicLesson(db, { lessonId })`:
   - Herkese açık hafif sorgudur; öğretmen oturumu gerektirmez.
   - `typeof lessonId !== 'string' || lessonId.trim().length === 0` veya ders veritabanında yoksa `TahtaDataError('not_found')` (`404`).
   - Mevcut `lessonTitle(approved_text)` yardımcısıyla ilk dolu satırdan (en fazla 80 karakter) başlık üretir.
   - Dönüş: **yalnızca** `{ id, title, status }`.
   - **Gizlilik sınırı**: Çıktıda kesinlikle `owner_session`, `levels`, tam `text` (`approved_text`), `source`, `answer`, `serverOnly` veya öğrenci/teslim verisi **bulunmaz**.

### 8.2. `backend/tahta-routes.js` Ek Sözleşmeleri (`[Sonnet]`)

1. **Hata Tablosu (`ERRORS`) Güncellemesi**:
   - `already_published: [409, 'Yayımlanmış ders düzenlenemez.']`
   - (`wrong_result: [422, 'Tahtadaki sonuç hatalı görünüyor, metni kontrol edin.']` korunur.)

2. **Yeni / Güncellenen HTTP Uçları**:

| Metot | Yol | Yetki | İstek Gövdesi | Başarılı Yanıt | Olası Hata Kodları (HTTP) |
| --- | --- | --- | --- | --- | --- |
| `PATCH` | `/api/lessons/:id` | Öğretmen (Ders sahibi) | `{ text?: string, levels?: { basic?: string, standard?: string, advanced?: string } }` | `200 { id, text, levels, source, status }` | `400` (`invalid_json`, `invalid_lesson`), `401` (`unauthorized`), `403` (`forbidden`), `404` (`not_found`), `409` (`already_published`), `413` (`payload_too_large`) |
| `GET` | `/api/lessons/:id/public` | Herkese açık | — | `200 { id, title, status }` | `400` (`invalid_lesson` bozuk URI), `404` (`not_found`), `405` (`method_not_allowed`) |
| `GET` | `/api/health` | Herkese açık | — | `200 { ok: true }` (`db.prepare('SELECT 1 AS ok').get()` başarılıysa) | `503 { ok: false }` (DB kapalı/hatalıysa, iç hata sızdırmadan), `405` (`method_not_allowed`) |
| `POST` | `/api/session` | Herkese açık | — | Yeni oturumda `Set-Cookie: tahta_session=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200` (`12 saat`) ile `201 { active: true }` | `405` |

> Not: `DELETE /api/session` çerez sıfırlaması `Max-Age=0` olarak kalır. `lessons/:id` rotası artık hem `GET` hem `PATCH` kabul eder (`Allow: GET, PATCH`).

### 8.3. `backend/server.js` Zaman Aşımı Sertleştirmesi (`[Neon]`)
Yerel CPU üzerinde 40+ saniye sürebilen tahta okuma / anlatım üretimi isteklerinin Node HTTP sunucusu tarafından yarıda kesilmemesi için `createAppServer` içinde oluşturulan `server` örneğinde aşağıdaki değerler açıkça atanır:
- `server.requestTimeout = 0` (istek/yanıt toplam süre sınırı devre dışı)
- `server.headersTimeout = 60_000` (60 saniye başlık okuma zaman aşımı)
- `server.keepAliveTimeout = 65_000` (65 saniye kalıcı bağlantı zaman aşımı)

### 8.4. Adım 2 Çakışmasız Görev ve Dalga Planı

| Dalga | Görev | Etiket | Sahip Olunan Dosyalar | Bağımlılık |
| --- | --- | --- | --- | --- |
| **Dalga 1** (Paralel) | **Görev 2.1**: `updateLesson` ve `getPublicLesson` sorguları + birim/sızıntı testleri | `[Sonnet]` | `database/queries.js`, `tests/database.test.js` | Yok |
| **Dalga 1** (Paralel) | **Görev 2.2**: `requestTimeout = 0`, `headersTimeout = 60_000`, `keepAliveTimeout = 65_000` ayarları | `[Neon]` | `backend/server.js` | Yok |
| **Dalga 2** | **Görev 2.3**: `PATCH /api/lessons/:id`, `GET /api/lessons/:id/public`, `GET /api/health`, `already_published` (409) ve `Max-Age=43200` | `[Sonnet]` | `backend/tahta-routes.js` | Görev 2.1 |
| **Dalga 3** | **Görev 2.4**: Yeni uçlar, `public` gizlilik sınırı, `Max-Age=43200`, `PATCH` sahiplik/yayımlı ders reddi, `/api/health` (200/503) ve sunucu timeout testleri | `tester` (Hydrogen) | `tests/tahta-routes.test.js` | Görev 2.2 ve Görev 2.3 |

### 8.5. Adım 2 Ek Kabul Kriterleri
1. Mevcut **93 test** kırılmadan geçmeli; yeni `database` ve `tahta-routes` testleriyle birlikte `npm test` **0 hata** vermelidir.
2. Taslak ders sahibi `PATCH /api/lessons/:id` ile `text` ve/veya `levels` alanlarını güncelleyebilmeli; ders yayımlandıktan sonra aynı uç `409 already_published` döndürmeli; başka öğretmen `403 forbidden`, oturumsuz istek `401 unauthorized` almalıdır.
3. `GET /api/lessons/:id/public` yalnızca `{ id, title, status }` döndürmeli; `levels`, `text`, `owner_session`, `answer`, `serverOnly` veya öğrenci verisi kesinlikle sızmamalıdır.
4. `GET /api/health` sağlıklı veritabanında `200 { ok: true }`, veritabanı hatasında iç detay sızdırmadan `503 { ok: false }` döndürmelidir.
5. `POST /api/session` yanıtındaki `Set-Cookie` başlığı `Max-Age=43200` içermeli ve `createAppServer()` ile üretilen sunucuda `requestTimeout === 0`, `headersTimeout === 60_000`, `keepAliveTimeout === 65_000` doğrulanmalıdır.
