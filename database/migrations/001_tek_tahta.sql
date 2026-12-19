-- Tek Tahta, Farklı Öğrenme: ders, deneme ve soru sonuçları.
-- Kişisel veri tutulmaz; oturumlar takma kimliktir.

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
  session_id   TEXT NOT NULL,
  level        TEXT NOT NULL CHECK (level IN ('basic', 'standard', 'advanced')),
  answers_json TEXT,
  score        INTEGER,
  total        INTEGER,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  submitted_at TEXT,
  UNIQUE (lesson_id, session_id)
);

CREATE TABLE IF NOT EXISTS attempt_results (
  attempt_id  TEXT NOT NULL REFERENCES attempts(id),
  question_id TEXT NOT NULL,
  objective   TEXT NOT NULL,
  correct     INTEGER NOT NULL CHECK (correct IN (0, 1)),
  PRIMARY KEY (attempt_id, question_id)
);

CREATE INDEX IF NOT EXISTS attempts_lesson_submitted ON attempts (lesson_id, submitted_at);
