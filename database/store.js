// SQLite bağlantısı ve şema kurulumu. Tek sunucu, tek veritabanı.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'

const MIGRATIONS = ['001_tek_tahta.sql', '002_offline_results.sql']

// path verilmezse bellek içi veritabanı açılır (testler için).
export function openDatabase(path = ':memory:') {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON')
  for (const file of MIGRATIONS)
    db.exec(readFileSync(new URL(`./migrations/${file}`, import.meta.url), 'utf8'))
  return db
}

// fn'i tek işlemde çalıştırır; hata olursa hiçbir şey yazılmaz.
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
