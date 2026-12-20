-- Çevrimdışı çözülen soru paketlerinin sonuçları. Öğrenci cihazı bağlantı gelince gönderir.
-- client_id cihazda üretilir; aynı sonuç tekrar gelirse yeni satır açılmaz.
CREATE TABLE IF NOT EXISTS offline_results (
  client_id    TEXT PRIMARY KEY,
  packet_id    TEXT NOT NULL,
  student_no   TEXT NOT NULL,
  student_name TEXT NOT NULL,
  score        INTEGER NOT NULL CHECK (score >= 0),
  total        INTEGER NOT NULL CHECK (total > 0 AND score <= total),
  wrong_json   TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  received_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
