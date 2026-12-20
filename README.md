# Tek Tahta, Farklı Öğrenme

Aynı sınıfta farklı düzeyde öğrenciler var, öğretmenin ise herkese ayrı materyal hazırlayacak vakti yok. Tek Tahta, öğretmenin kendi tahtasını üç düzeye uyarlıyor ve sınıfın hangi adımda zorlandığını gösteriyor. **Kararı öğretmen veriyor.**

BİLTAG Hackathon, Alt Tema 3: Öğretmeni Güçlendiren Yapay Zekâ.

## Nasıl çalışır?

1. **Öğretmen tahtanın fotoğrafını yükler** veya işlemi elle yazar. Okunamayan rakamlar `[?]` ile işaretlenir.
2. **Öğretmen metni kontrol eder**, gerekirse düzeltir. Tahtadaki sonuç yanlışsa sistem uyarır ve devam etmez.
3. **Temel, standart ve ileri olmak üzere üç anlatım oluşur.** Öğretmen yayımlamadan önce hepsini düzenleyebilir.
4. **Öğretmen dersi yayımlar** ve bağlantıları paylaşır. Her düzeyin ayrı bir bağlantısı vardır, genel bağlantıda düzeyi öğrenci seçer.
5. **Öğrenci kendi düzeyindeki anlatımı okur**, isterse sesli dinler ve üç soruyu çözer. Yanlış yaparsa ilgili adım için kısa bir ipucu alır.
6. **Öğretmen sınıf özetini görür:** kaç öğrenci tamamladı, hangi adımda zorlanıldı, hangi konu tekrar edilmeli.

Şu an desteklenen konu: **kesirlerle toplama**. Bir tahtada tek işlem işlenir.

## Yapay zekâya neyi bırakmadık?

Dil modelleri hesap hatası yapabilir, bu yüzden hesabı modele bırakmadık.

| İş | Kim yapıyor? |
|---|---|
| Fotoğraftaki yazıyı okumak | Yapay zekâ, ardından öğretmen kontrol eder |
| Ortak paydayı ve sonucu hesaplamak | Kod |
| Üç düzeyde anlatım yazmak | Yapay zekâ, hesaplanmış adımları kullanarak |
| Anlatımdaki işlemleri denetlemek | Kod |
| Soruları puanlamak ve özeti çıkarmak | Kod |
| Dersi yayımlamak | Öğretmen |

İşlemleri denetimden geçmeyen anlatım kabul edilmez. Yapay zekâya ulaşılamazsa anlatımlar tahtadaki işleme göre hazır cümle kalıplarıyla yazılır. Ekrandaki etiket metnin kaynağını gösterir: "Yapay zekâ", "Hazır kalıp" veya "Öğretmen düzenledi".

## Kurulum

[Node.js 24](https://nodejs.org) veya üstü gerekir.

```bash
npm install
cp .env.example .env
npm start
```

Ardından tarayıcıda <http://localhost:3000> adresini açın.

### Ayarlar

Ayarlar `.env` dosyasındadır. Bu dosya repoya eklenmez.

| Anahtar | Açıklama |
|---|---|
| `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) üzerinden alınır. Birden çok anahtar virgülle ayrılır, biri hata verirse sıradakine geçilir. |
| `TAHTA_SESSION_SECRET` | Öğretmen oturumunu imzalar. Örnek değeri mutlaka kendi rastgele değerinizle değiştirin. |
| `PORT`, `HOST` | Sunucunun adresi. Varsayılan `3000` ve `0.0.0.0`. |
| `TAHTA_DB_PATH` | SQLite veritabanı dosyasının yolu. Varsayılan `./tahta.db`. |

Rastgele bir oturum anahtarı üretmek için:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### API anahtarı olmadan denemek

`GEMINI_API_KEY` boşsa fotoğraf okunmaz ama akışın geri kalanı çalışır. Tahta metnindeki örneği silin, yerine `2/3 + 1/4` yazıp **3 Düzey Oluştur** düğmesine basın.

### Öğrenci bağlantısını telefonda açmak

Bilgisayar ve telefon aynı ağda olmalıdır. Öğretmen sayfasını `localhost` yerine bilgisayarın ağ adresiyle açın, örneğin `http://192.168.1.20:3000`. Öğrenci bağlantıları bu adresle oluşur. Sayfa telefonda açılmazsa güvenlik duvarının 3000 portuna izin verdiğini kontrol edin.

## Testler

```bash
npm test
```

Testler internet ve API anahtarı gerektirmez.

## Proje yapısı

| Klasör | İçerik |
|---|---|
| `backend/` | HTTP sunucusu, API uçları, fotoğraf hazırlama, yapay zekâ ve matematik denetimi |
| `core/` | Soruların puanlanması ve destek seçimi |
| `database/` | SQLite şeması ve sorgular |
| `education/` | Sorular, kazanımlar ve ipuçları |
| `frontend/` | Öğretmen, öğrenci ve sınıf özeti ekranları |
| `tests/` | Otomatik testler |
| `docs/` | Geliştirme sırasındaki plan, API uçları ve teknik kararlar |

Arayüz düz HTML, CSS ve JavaScript ile yazıldı. Sunucu ve veritabanı için Node.js'in yerleşik modülleri kullanıldı. Tek dış paket, fotoğrafları işleyen `sharp`.

## Veri ve gizlilik

- Tahta fotoğrafı ve tahta metni Google Gemini API'sine gönderilir. Fotoğrafta öğrenci yüzü veya adı bulunmamalıdır.
- Öğrencinin adı, numarası ve yanıtları yapay zekâya gönderilmez, sunucudaki veritabanında kalır.
- Sınıf özetini ve öğrenci ayrıntılarını yalnızca dersi oluşturan öğretmen oturumu görebilir.
- Cevap anahtarı öğrencinin tarayıcısına gönderilmez.

## Bilinen sınırlar

- Yalnızca kesirlerle toplama desteklenir. Sorular konuya göre hazırlanmıştır, tahtadaki işleme göre değişmez.
- Otomatik denetim işlemlerin doğruluğuna bakar. Cümlelerin anlamını yayımlamadan önce öğretmen kontrol etmelidir.
- Fotoğraf okuma internet gerektirir, hata yapabilir ve az sayıda fotoğrafla denendi. Okunan metni öğretmen kontrol etmelidir.
- Öğretmen hesabı yoktur, oturum tarayıcıda 12 saat sürer. Süre dolunca eski derslere o tarayıcıdan ulaşılamaz.
- Öğrenciler şifre kullanmaz, numara ve adla girer.

## Ekip

| | Sorumluluk |
|---|---|
| Arda | Yapay zekâ: tahta okuma, anlatım üretme, matematik denetimi |
| Mert | Sunucu, API ve fotoğraf hazırlama |
| Muhammed | Veritabanı, puanlama ve eğitim içeriği |
| Osman | Arayüz |
