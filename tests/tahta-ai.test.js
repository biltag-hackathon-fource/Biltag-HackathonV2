import { test, mock, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readBoard, generateLevels, parseOperation, areLevelsValid } from '../backend/tahta-ai.js'

const sample = JSON.parse(readFileSync(new URL('../docs/tek-tahta.json', import.meta.url), 'utf8'))
const operation = parseOperation(sample.text)
const withLevel = (level, text) => ({ ...sample.levels, [level]: text })

test('model yokken okuma elle girişe yönlendirir', async () => {
  assert.deepEqual(await readBoard({ bytes: Buffer.from(''), mimeType: 'image/png' }), {
    text: '',
    needsReview: true
  })
})

test('model yokken anlatım tahtadaki işleme göre hazır kalıpla yazılır', async () => {
  assert.deepEqual(await generateLevels('2/3 + 1/4 = ?'), {
    levels: {
      basic: 'Bir bütünü 12 eş parçaya böl. 2/3 için 8 parça, 1/4 için 3 parça al. Toplam 11 parça olur. 2/3 + 1/4 = 11/12.',
      standard: 'Ortak payda 12 olur. Genişlet: 2/3 = 8/12 ve 1/4 = 3/12. Payları topla: 8/12 + 3/12 = 11/12.',
      advanced: 'Kaplarda sırasıyla 2/3 litre ve 1/4 litre su var. Hepsi boş bir kovaya dökülürse kovada kaç litre su olur? 2/3 + 1/4 = 8/12 + 3/12 = 11/12. Kovada 11/12 litre su olur. 1 litreye tamamlamak için 1 - 11/12 = 1/12 litre daha gerekir.'
    },
    source: 'template'
  })
})

test('hazır kalıp sonuca ve paydalara göre değişir', async () => {
  const above = (await generateLevels('4/5 + 1/2')).levels
  assert.match(above.basic, /^Aynı büyüklükte birden fazla bütün al ve her birini 10 eş parçaya böl\./)
  assert.match(above.advanced, /13\/10 - 1 = 3\/10 litre fazladır\.$/)
  const simplified = (await generateLevels('5/12 + 1/4')).levels
  assert.match(simplified.basic, /Toplam 8 parça olur\. 5\/12 \+ 1\/4 = 8\/12 = 2\/3\.$/)
  const whole = (await generateLevels('3/8 + 5/8')).levels
  assert.equal(whole.standard, 'Paydalar zaten eşit. Payları topla ve sonucu sadeleştir: 3/8 + 5/8 = 8/8 = 1.')
  assert.match(whole.advanced, /Kovada tam 1 litre su olur\.$/)
})

test('hazır kalıp her kesir toplamında matematik denetiminden geçer', async () => {
  const fractions = []
  for (let d = 2; d <= 12; d++) for (let n = 1; n <= d + 1; n++) fractions.push(`${n}/${d}`)
  const boards = fractions.flatMap(a => fractions.map(b => `${a} + ${b}`))
  boards.push('1/2 + 1/4 + 1/8', '3/4 + 5/6 + 1/2', '1 1/2 + 1/4', '1 + 1/2', '10/20 + 5/20', '1/99 + 1/98', '0/4 + 1/4', '4/2 + 1/2')
  for (const board of boards) {
    const { levels, source } = await generateLevels(board)
    assert.equal(source, 'template')
    assert.equal(areLevelsValid(levels, parseOperation(board)), true, `${board}\n${Object.values(levels).join('\n')}`)
  }
})

test('konu dışı metin için anlatım yazılmaz', async () => {
  for (const text of ['', 'Fotosentez', '3 + 4 = 7', '1/2 - 1/4', '1/0 + 1/4'])
    await assert.rejects(generateLevels(text), { code: 'no_fraction_sum' }, text)
})

test('çok satırlı tahtada ilk işlem ve değeri bulunur', () => {
  const board = 'Kesirlerde Toplama\n1/2 + 1/4 = ?\n1/2 = 2/4\n2/4 + 1/4 = 3/4'
  assert.deepEqual(parseOperation(board).terms, [[1, 2], [1, 4]])
})

test('farklı sonuçlu iki işlem reddedilir', () => {
  assert.throws(() => parseOperation('1/2 + 1/4\n1/3 + 1/6'), { code: 'conflicting_sums' })
})

test('ortak örnek doğrulamadan geçer', () => {
  assert.equal(areLevelsValid(sample.levels, operation), true)
})

test('geçerli yazım biçimleri kabul edilir', () => {
  for (const text of [
    '- 1/2 + 1/4: paylar 2 + 1 = 3 olur, 2/4 + 1/4 = 3/4.',
    '1 × 2 = 2 ve 2 × 2 = 4 olduğundan 1/2 = 2/4. 1/2 + 1/4 = 3/4',
    '1/4 + 1/2 = 6/8 = 3/4'
  ]) assert.equal(areLevelsValid(withLevel('standard', text), operation), true, text)
  const improper = parseOperation('1/2 + 2/3')
  const levels = {
    basic: '1/2 + 2/3 = 7/6',
    standard: '1/2 + 2/3 = 3/6 + 4/6 = 7/6',
    advanced: '1/2 + 2/3 = 7/6 = 1 1/6'
  }
  assert.equal(areLevelsValid(levels, improper), true)
})

test('hatalı anlatımlar reddedilir', () => {
  for (const text of [
    '',
    '1/2 + 1/4 = 2/6',
    '1/2 + 1/4 = 2/4 + 1/4 = 3/8',
    '1/2 = 3/4 ve 1/2 + 1/4 = 3/4',
    '1/3 + 5/12 = 3/4',
    '1/2 ile 1/4 toplanır.',
    '1/4 + 1/2 = ? Önce 2/4 + 2/4 = 4/4 = 1. Bu da 1/2 + 1/4 = 3/4 eder.'
  ]) assert.equal(areLevelsValid(withLevel('advanced', text), operation), false, text)
  assert.equal(areLevelsValid(withLevel('advanced', sample.levels.basic), operation), false)
  assert.equal(areLevelsValid({ basic: sample.levels.basic }, operation), false)
  assert.equal(areLevelsValid(null, operation), false)
})

const hasConsistentMath = statement =>
  areLevelsValid(withLevel('advanced', `${statement}. 1/2 + 1/4 = 3/4.`), operation)

test('tahtadaki sonuç doğruysa veya yazılmamışsa üretim yapılır', async () => {
  for (const text of [
    '1/2 + 1/4 = 3/4',
    '1/2 + 1/4 = 2/4 + 1/4 = 3/4',
    '1/2 + 1/4',
    '1/2 + 1/4 = ?',
    '1/2 + 1/4\n= 2/4 + 1/4\n= 3/4',
    '1/2 + 1/4 =\n1/2 = 2/4',
    '1) 1/2 + 1/4 = 3/4',
    '(1/2 + 1/4 = 3/4)',
    '? + 1/4 = 3/4\n1/2 + 1/4 = 3/4'
  ]) assert.equal((await generateLevels(text)).source, 'template', text)
})

test('tahtadaki yanlış sonuç wrong_result verir', async () => {
  for (const text of [
    '1/2 + 1/4 = 2/6',
    '1/2 + 1/4 = 2/4 + 1/4 = 3/8',
    '1/2 + 1/4\n= 2/4 + 1/4\n= 3/8',
    '1/2 = 2/6\n1/2 + 1/4 = 3/4',
    '1/2 + 1/4 = 1/0',
    '1/2 + 1/4 = 2/4 + 1/6'
  ]) await assert.rejects(generateLevels(text), { code: 'wrong_result' }, text)
})

test('parseOperation sonucu denetlemez, çelişen toplamları ayırır', () => {
  assert.deepEqual(parseOperation('1/2 + 1/4 = 2/6').terms, [[1, 2], [1, 4]])
  assert.throws(() => parseOperation('2/4 + 1/4 = 3/4 ve 1/3 + 1/3 = 2/3'), { code: 'conflicting_sums' })
  assert.throws(() => parseOperation('0,5 + 0,25 = 0,75'), { code: 'no_fraction_sum' })
  assert.throws(() => parseOperation('2/4 + 0,5'), { code: 'no_fraction_sum' })
})

test('ayrı satırlardaki farklı işlemler conflicting_sums olarak kalır', async () => {
  await assert.rejects(generateLevels('2/4 + 1/4 = 3/4 ve 1/3 + 1/3 = 2/3'), { code: 'conflicting_sums' })
  await assert.rejects(generateLevels('3 + 4 = 8'), { code: 'no_fraction_sum' })
})

test('tam sayılı, çok terimli ve sadeleşmemiş toplamlar doğru hesaplanır', async () => {
  for (const text of ['1 1/2 + 1/4 = 1 3/4', '1/2 + 1/4 + 1/8 = 7/8', '10/20 + 5/20 = 15/20'])
    assert.equal((await generateLevels(text)).source, 'template', text)
})

test('dört işlem, parantez ve öncelik içeren doğru eşitlikler kabul edilir', () => {
  for (const statement of [
    '1/2 = (1 × 2)/(2 × 2) = 2/4',
    '1 - 3/4 = 1/4',
    '1 − 3/4 = 1/4',
    '1/3 = (1 × 2)/(3 × 2) = 2/6',
    '3/4 ÷ 3 = 1/4',
    '2 × 3/4 = 3/2',
    '1 + 2 × 3 = 7',
    '(1 + 2) × 3 = 9',
    '1 - 1/2 - 1/4 = 1/4',
    '8 ÷ 4 ÷ 2 = 1',
    '1 - (1/2 + 1/4) = 1/4',
    '1/4 - 1/2 = -1/4',
    '2 x 2 = 4 ve 2 * 3 = 6',
    '**3/4 = 6/8**',
    '* 3/4 = 6/8',
    'Sonuç = 3/4'
  ]) assert.equal(hasConsistentMath(statement), true, statement)
})

test('yanlış eşitlikler reddedilir', () => {
  for (const statement of [
    '1/2 = (1 × 2)/(2 × 2) = 3/4',
    'Geriye 1 - 3/4 = 2/4 kalır',
    '3/4 ÷ 3 = 1/2',
    '2 × 3/4 = 6/8',
    '1 + 2 × 3 = 9',
    '1 - 1/2 - 1/4 = 3/4',
    '1/2 - 1/4 = -1/4',
    '1 ÷ 0 = 0',
    '1 - (1/2 + 1/4) = 3/4'
  ]) assert.equal(hasConsistentMath(statement), false, statement)
})

test('ondalık sayılar kesir olarak karşılaştırılır', () => {
  for (const text of ['1/2 + 1/4 = 0,75 = 3/4', '1/2 + 1/4 = 0.75 = 3/4'])
    assert.equal(areLevelsValid(withLevel('advanced', text), operation), true, text)
  assert.equal(hasConsistentMath('3/4 = 0,7'), false)
})

test('bozuk parantezli veya işaretli okuma çökmez', async () => {
  for (const text of ['(1/2 1/4) = 3/4\n1/2 + 1/4', '1/2 + 1/4 = (', ')( 1/2 + 1/4 = () 3/4', '3/4 + + = 1/2\n1/2 + 1/4'])
    assert.equal((await generateLevels(text)).source, 'template', text)
})

test('iki nokta bölme olarak hesaplanır', async () => {
  for (const statement of ['1/2 : 2 = 1/4', '6:3 = 2', '(1 + 2) : 3 = 1', '1/2 = (2 : 2)/(4 : 2)'])
    assert.equal(hasConsistentMath(statement), true, statement)
  for (const statement of ['1/2 : 2 = 1/2', '6 : 2 = 2', '6:3 = 3'])
    assert.equal(hasConsistentMath(statement), false, statement)
  assert.equal((await generateLevels('1/2 + 1/4 = 3/4\n6 : 3 = 2')).source, 'template')
  await assert.rejects(generateLevels('1/2 + 1/4 = 3/4\n6 : 2 = 2'), { code: 'wrong_result' })
})

test('başlık ve saatteki iki nokta bölme sayılmaz', async () => {
  for (const text of [
    'Adım 1: 1/2 + 1/4 = 3/4',
    'Toplama : 1/2 + 1/4 = 3/4',
    'Soru 1:1/2 + 1/4',
    'Saat 09:00 – 12:00\n1/2 + 1/4 = 3/4'
  ]) assert.equal((await generateLevels(text)).source, 'template', text)
})

const image = { bytes: Buffer.from('tahta'), mimeType: 'image/png' }
const modelLevels = {
  basic: 'Bir pastayı dört eş dilime böl. 1/2 iki dilim, 1/4 bir dilimdir. 1/2 + 1/4 = 3/4.',
  standard: 'Paydaları eşitle: 1/2 = 2/4. Sonra topla: 2/4 + 1/4 = 3/4.',
  advanced: 'Ali yolun 1/2 kadarını, sonra 1/4 kadarını yürüdü. 1/2 + 1/4 = 3/4. Kalan: 1 - 3/4 = 1/4.'
}
const reply = content => Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })

function useModel(...replies) {
  process.env.GEMINI_API_KEY = 'deneme-anahtari'
  const pending = [...replies]
  return mock.method(globalThis, 'fetch', async () => {
    const next = pending.length > 1 ? pending.shift() : pending[0]
    if (next instanceof Error) throw next
    return next.clone()
  })
}
const sentBody = (fetchMock, call = 0) => JSON.parse(fetchMock.mock.calls[call].arguments[1].body)

beforeEach(() => {
  delete process.env.GEMINI_API_KEY
  mock.method(console, 'warn', () => {})
})
afterEach(() => mock.restoreAll())

test('okuma görseli modele gönderir ve satırları birleştirir', async () => {
  const fetchMock = useModel(reply({ lines: ['Kesirlerde Toplama', '1/2 + 1/4 = ?', '2/4 + 1/4 = 3/4'] }))
  assert.deepEqual(await readBoard(image), {
    text: 'Kesirlerde Toplama\n1/2 + 1/4 = ?\n2/4 + 1/4 = 3/4',
    needsReview: false
  })
  const body = sentBody(fetchMock)
  assert.equal(body.model, 'gemini-3.5-flash-lite')
  assert.equal(
    body.messages.at(-1).content.at(-1).image_url.url,
    `data:image/png;base64,${image.bytes.toString('base64')}`
  )
  assert.equal(fetchMock.mock.calls[0].arguments[1].headers.Authorization, 'Bearer deneme-anahtari')
})

test('LaTeX ve tek karakterli kesirler a/b biçimine çevrilir', async () => {
  useModel(reply({ lines: ['$\\frac{1}{2} + \\frac{1}{4}$ = ¾', '1½ bütün'] }))
  assert.deepEqual(await readBoard(image), { text: '1/2 + 1/4 = 3/4\n1 1/2 bütün', needsReview: false })
})

test('şüpheli okuma metni korur ve kontrol ister', async () => {
  for (const line of ['12 + 14', '1/2 + [?]', '1/2 + 1/4 = 3/4 [?]', '1/2 + 1/4 = 2/6']) {
    useModel(reply({ lines: [line] }))
    assert.deepEqual(await readBoard(image), { text: line, needsReview: true }, line)
  }
})

test('yarım yazılan kesir eksik olarak işaretlenir', async () => {
  for (const [line, text] of [
    ['6/ + 1/ = 7/', '6/[?] + 1/[?] = 7/[?]'],
    ['8/___ + 3/__ = 11/', '8/[?] + 3/[?] = 11/[?]'],
    ['6/10 + 1/? = 7/10', '6/10 + 1/[?] = 7/10'],
    ['?/5 + /10 = ?', '[?]/5 + [?]/10 = ?'],
    ['6/10 + 1/10 = •/10', '6/10 + 1/10 = [?]/10']
  ]) {
    useModel(reply({ lines: ['1/2 + 1/4 = ?', line] }))
    assert.deepEqual(await readBoard(image), { text: `1/2 + 1/4 = ?\n${text}`, needsReview: true }, line)
  }
  useModel(reply({ lines: ['1 / 2 + 1/4 = ?'] }))
  assert.deepEqual(await readBoard(image), { text: '1 / 2 + 1/4 = ?', needsReview: false })
})

test('toplam bir bütünü aşarsa modele ayrı miktarlarla anlatması söylenir', async () => {
  for (const [board, expected] of [
    ['4/5 + 1/2 = ?', true],
    ['1/2 + 1/2 = ?', false],
    ['1/2 + 1/4 = ?', false]
  ]) {
    const fetchMock = useModel(reply(modelLevels))
    await generateLevels(board)
    assert.equal(sentBody(fetchMock).messages.at(-1).content.includes('1 bütünden büyük'), expected, board)
    mock.restoreAll()
  }
})

test('anahtar yoksa dışarıya istek gitmez', async () => {
  const fetchMock = useModel(reply(modelLevels))
  delete process.env.GEMINI_API_KEY
  assert.deepEqual(await readBoard(image), { text: '', needsReview: true })
  assert.equal((await generateLevels(sample.text)).source, 'template')
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('bir modelin kotası dolarsa diğer modele geçilir', async () => {
  const quota = new Response('', { status: 429 })
  const writing = useModel(quota, reply(modelLevels))
  assert.equal((await generateLevels(sample.text)).source, 'model')
  assert.deepEqual(
    [sentBody(writing).model, sentBody(writing, 1).model],
    ['gemini-helium', 'gemini-3.5-flash-lite']
  )
  mock.restoreAll()
  const reading = useModel(quota, reply({ lines: ['1/2 + 1/4 = ?'] }))
  assert.deepEqual(await readBoard(image), { text: '1/2 + 1/4 = ?', needsReview: false })
  assert.equal(sentBody(reading, 1).model, 'gemini-helium')
})

test('kotası dolan anahtardan sıradakine geçilir, sonuncudan başa dönülür', async () => {
  const quota = new Response('', { status: 429 })
  const answer = reply(modelLevels)
  const fetchMock = useModel(quota, answer, answer, quota, answer)
  process.env.GEMINI_API_KEY = 'birinci, ikinci'
  for (let request = 0; request < 3; request++) {
    assert.equal((await generateLevels(sample.text)).source, 'model')
  }
  assert.deepEqual(
    fetchMock.mock.calls.map(call => call.arguments[1].headers.Authorization),
    ['Bearer birinci', 'Bearer ikinci', 'Bearer ikinci', 'Bearer ikinci', 'Bearer birinci']
  )
  assert.ok(fetchMock.mock.calls.every((_, call) => sentBody(fetchMock, call).model === 'gemini-helium'))
})

test('geçersiz anahtarda takılı kalınmaz, çalışan anahtara dönülür', async () => {
  const quota = new Response('', { status: 429 })
  const invalid = new Response('', { status: 400 })
  const answer = reply(modelLevels)
  const fetchMock = useModel(quota, invalid, answer, answer)
  process.env.GEMINI_API_KEY = 'iyi,bozuk'
  for (let request = 0; request < 2; request++) {
    assert.equal((await generateLevels(sample.text)).source, 'model')
  }
  assert.deepEqual(
    fetchMock.mock.calls.map(call => call.arguments[1].headers.Authorization),
    ['Bearer iyi', 'Bearer bozuk', 'Bearer iyi', 'Bearer iyi']
  )
})

test('bütün anahtarların kotası dolarsa istek sonlanır ve hazır kalıba düşülür', async () => {
  const fetchMock = useModel(new Response('', { status: 429 }))
  process.env.GEMINI_API_KEY = 'birinci,ikinci'
  assert.equal((await generateLevels(sample.text)).source, 'template')
  assert.equal(fetchMock.mock.callCount(), 4)
})

test('okuma sırasında servis kesilirse elle girişe düşülür', async () => {
  for (const failure of [new TypeError('fetch failed'), new Response('', { status: 500 }), reply({ lines: 'x' }), reply(null)]) {
    useModel(failure)
    assert.deepEqual(await readBoard(image), { text: '', needsReview: true })
  }
})

test('doğrulanan model anlatımları döner, modele doğru adımlar verilir', async () => {
  const fetchMock = useModel(reply(modelLevels))
  assert.deepEqual(await generateLevels('1/2 + 1/4 = ?'), { levels: modelLevels, source: 'model' })
  assert.match(sentBody(fetchMock).messages.at(-1).content, /1\/2 = 2\/4\n2\/4 \+ 1\/4 = 3\/4/)
})

test('ilk anlatım hatalıysa bir kez daha denenir', async () => {
  const fetchMock = useModel(reply({ ...modelLevels, advanced: '1/2 + 1/4 = 2/6' }), reply(modelLevels))
  assert.equal((await generateLevels(sample.text)).source, 'model')
  assert.equal(fetchMock.mock.callCount(), 2)
})

test('anlatımlar doğrulanamazsa hazır kalıba düşülür', async () => {
  const fetchMock = useModel(reply({ ...modelLevels, advanced: '2/4 + 2/4 = 4/4 = 1. 1/2 + 1/4 = 3/4' }))
  assert.equal((await generateLevels(sample.text)).source, 'template')
  assert.equal(fetchMock.mock.callCount(), 2)
})

test('iki model de cevap vermezse hazır kalıba düşülür', async () => {
  const fetchMock = useModel(new TypeError('fetch failed'))
  assert.equal((await generateLevels(sample.text)).source, 'template')
  assert.equal(fetchMock.mock.callCount(), 2)
})

test('konu dışı veya hatalı metin modele gönderilmez', async () => {
  const fetchMock = useModel(reply(modelLevels))
  await assert.rejects(generateLevels('Fotosentez'), { code: 'no_fraction_sum' })
  await assert.rejects(generateLevels('1/2 + 1/4 = 2/6'), { code: 'wrong_result' })
  assert.equal(fetchMock.mock.callCount(), 0)
})
