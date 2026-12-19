// Hazır örnek ders: model olmadan akışı denemek ve model erişimi yoksa demo için.
// Ortak deneme verisinden yalnızca metin ve üç anlatım alınır; cevap anahtarı derse yazılmaz.
import { readFileSync } from 'node:fs'
import { transaction } from './store.js'
import { createLesson, publishLesson } from './queries.js'

const SAMPLE_SOURCE = 'sample'

function readSample() {
  const { text, levels } = JSON.parse(
    readFileSync(new URL('../docs/tek-tahta.json', import.meta.url), 'utf8')
  )
  return { text, levels }
}

// Her çağrı yeni, yayımlanmış ve source: 'sample' etiketli bir ders açar.
export function seedSampleLesson(db, { ownerSession } = {}) {
  const { text, levels } = readSample()
  return transaction(db, () => {
    const lesson = createLesson(db, { ownerSession, text, levels, source: SAMPLE_SOURCE })
    publishLesson(db, { lessonId: lesson.id, ownerSession })
    return lesson
  })
}
