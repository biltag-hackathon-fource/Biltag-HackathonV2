-- Tek Tahta, Farklı Öğrenme: öğrenci, ders, deneme ve soru sonuçları.
-- Öğrenci numarası birincil anahtardır ve öğrenci ismiyle bağlanır.
-- Öğretmen tarafında ders sahipliği tarayıcı oturumuyla tutulur.

CREATE TABLE IF NOT EXISTS students (
  student_no TEXT PRIMARY KEY CHECK (student_no GLOB '[0-9]*' AND student_no NOT GLOB '*[^0-9]*'),
  name       TEXT NOT NULL CHECK (length(trim(name)) > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS lessons (
  id            TEXT PRIMARY KEY,
  owner_session TEXT NOT NULL,
  approved_text TEXT NOT NULL CHECK (length(trim(approved_text)) > 0),
  levels_json   TEXT NOT NULL,
  source        TEXT,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  published_at  TEXT
);

CREATE TABLE IF NOT EXISTS attempts (
  id           TEXT PRIMARY KEY,
  lesson_id    TEXT NOT NULL REFERENCES lessons(id),
  student_no   TEXT NOT NULL REFERENCES students(student_no),
  level        TEXT NOT NULL CHECK (level IN ('basic', 'standard', 'advanced')),
  answers_json TEXT,
  score        INTEGER,
  total        INTEGER,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  submitted_at TEXT,
  UNIQUE (lesson_id, student_no)
);

CREATE TABLE IF NOT EXISTS attempt_results (
  attempt_id  TEXT NOT NULL REFERENCES attempts(id),
  question_id TEXT NOT NULL,
  objective   TEXT NOT NULL,
  correct     INTEGER NOT NULL CHECK (correct IN (0, 1)),
  PRIMARY KEY (attempt_id, question_id)
);

CREATE INDEX IF NOT EXISTS attempts_lesson_submitted ON attempts (lesson_id, submitted_at);
