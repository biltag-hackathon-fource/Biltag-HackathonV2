// Öğretmen sunucusu ve öğrencinin cihazı aynı kesir hesabını ve anlatımları kullanır.
// Bu modül Node.js, ağ bağlantısı veya tarayıcı API'si gerektirmez.
export const isDecimal = token => /[.,]/.test(token)

export function fraction(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0)
    return [0, 0]
  let [divisor, rest] = [Math.abs(denominator), Math.abs(numerator)]
  while (rest) [divisor, rest] = [rest, divisor % rest]
  if (denominator < 0) divisor = -divisor
  return [numerator / divisor, denominator / divisor]
}

export function parseNumber(token) {
  const digits = token.match(/\d+/g)
  if (isDecimal(token)) return [Number(digits.join('')), 10 ** digits[1].length]
  if (digits.length === 1) return [Number(digits[0]), 1]
  const [whole, numerator, denominator] = [0, ...digits.map(Number)].slice(-3)
  return [whole * denominator + numerator, denominator]
}

export function addFractions([a, b], [c, d]) {
  return fraction(a * d + c * b, b * d)
}

export function normalizeMath(text) {
  return text
    .replace(/(?:\\[dt]?f|\f)rac\{(\d+)\}\{(\d+)\}/g, '$1/$2')
    .replaceAll('$', '')
    .replace(/(\d?)([¼-¾⅐-⅞])/g, (_, whole, symbol) =>
      `${whole && `${whole} `}${symbol.normalize('NFKC').replace('⁄', '/')}`
    )
}

function greatestCommonDivisor(a, b) {
  return b === 0 ? a : greatestCommonDivisor(b, a % b)
}

export function formatFraction([numerator, denominator]) {
  return denominator === 1 ? `${numerator}` : `${numerator}/${denominator}`
}

export function solve({ terms, value }) {
  const common = terms.reduce((lcm, [, d]) => (lcm / greatestCommonDivisor(lcm, d)) * d, 1)
  const parts = terms.map(([n, d]) => n * (common / d))
  const total = parts.reduce((sum, n) => sum + n, 0)
  const expansions = terms.flatMap((term, index) =>
    term[1] === common ? [] : [`${formatFraction(term)} = ${parts[index]}/${common}`]
  )
  const results = [...new Set([`${total}/${common}`, formatFraction(value)])]
  return {
    common,
    parts,
    total,
    results,
    expansions: [...new Set(expansions)],
    addition: [parts.map(n => `${n}/${common}`).join(' + '), ...results].join(' = ')
  }
}

export function writeFromTemplate(operation, solution = solve(operation)) {
  const { terms, value } = operation
  const { common, parts, total, results, expansions, addition } = solution
  const [n, d] = value
  const fractions = terms.map(formatFraction)
  const sum = fractions.join(' + ')
  const result = formatFraction(value)
  const list = items => typeof Intl.ListFormat === 'function'
    ? new Intl.ListFormat('tr').format(items)
    : items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' ve ' + items[items.length - 1]
  const whole = n > d ? 'Aynı büyüklükte birden fazla bütün al ve her birini' : 'Bir bütünü'
  const expand = expansions.length
    ? `Ortak payda ${common} olur. Genişlet: ${list(expansions)}.`
    : 'Paydalar zaten eşit.'
  const compare =
    n === d
      ? 'Kovada tam 1 litre su olur.'
      : n < d
        ? `Kovada ${result} litre su olur. 1 litreye tamamlamak için 1 - ${result} = ${formatFraction([d - n, d])} litre daha gerekir.`
        : `Kovada ${result} litre su olur. Bu, 1 litreden ${result} - 1 = ${formatFraction([n - d, d])} litre fazladır.`
  return {
    basic: `${whole} ${common} eş parçaya böl. ${fractions.map((f, i) => `${f} için ${parts[i]} parça`).join(', ')} al. Toplam ${total} parça olur. ${sum} = ${results.join(' = ')}.`,
    standard: `${expand} Payları topla${results.length > 1 ? ' ve sonucu sadeleştir' : ''}: ${addition}.`,
    advanced: `Kaplarda sırasıyla ${list(fractions.map(f => `${f} litre`))} su var. Hepsi boş bir kovaya dökülürse kovada kaç litre su olur? ${expansions.length ? `${sum} = ` : ''}${addition}. ${compare}`
  }
}

// Fotoğraftan gelen serbest metnin aksine, öğrencinin yazdığı işlemin tamamını
// doğrula. Eksik veya hatalı bir ifadeden yalnızca geçerli kısmı alıp çözme.
function readTerm(text) {
  if (!/^(?:\d+\s+)?\d+\/\d+$|^\d+$/.test(text))
    throw new RangeError('Kesirleri 2/4 + 5/7 biçiminde yaz. Her kesrin payı ve paydası olmalı.')
  const term = parseNumber(text)
  if (term[1] === 0) throw new RangeError('Payda sıfır olamaz. Kesir çizgisinin altındaki sayıyı değiştir.')
  if (!term.every(Number.isSafeInteger)) throw new RangeError('Sayılar çok büyük. Daha küçük sayılarla dene.')
  return term
}

// Tahta metni cümle veya birden fazla satır olabilir ("Toplayalım: 1/2 + 1/4 = 3/4").
// Cihazda üretimde ilk kesir toplama işlemini ayıklar; bulamazsa null döner.
const TERM = String.raw`(?:\d+\s+)?\d+\s*[/⁄]\s*\d+`
const EXPRESSION = new RegExp(`${TERM}(?:\\s*\\+\\s*${TERM})+(?:\\s*=\\s*(?:${TERM}|\\d+))?`)

export function findExpression(input) {
  return normalizeMath(String(input)).match(EXPRESSION)?.[0] ?? null
}

// Metinde birden fazla farklı işlem varsa hepsini sırayla verir (öğretmen hangisini seçeceğine karar verir).
export function findExpressions(input) {
  const all = normalizeMath(String(input)).match(new RegExp(EXPRESSION.source, 'g')) ?? []
  return [...new Set(all.map(item => item.replace(/\s+/g, ' ').trim()))]
}

export function createPractice(input) {
  const text = normalizeMath(input.trim()).replace(/\s*[/⁄]\s*/g, '/')
  if (!text) throw new RangeError('Önce bir kesir toplama işlemi yaz veya örneklerden birini seç.')
  if (text.includes(',')) throw new RangeError('Kesirlerin arasına artı (+) işaretini koy. Örneğin 2/4 + 5/7.')
  const [left, answer, extra] = text.split('=').map(item => item.trim())
  const operands = left.split('+').map(item => item.trim())
  if (extra !== undefined || operands.length < 2 || !left.includes('/'))
    throw new RangeError('Tek bir kesir toplama işlemi yaz. Örneğin 1/2 + 1/4.')

  const terms = operands.map(readTerm)
  const value = terms.map(term => fraction(...term)).reduce(addFractions)
  if (!value[1]) throw new RangeError('Sayılar çok büyük. Daha küçük sayılarla dene.')
  if (answer && answer !== '?') {
    const expected = fraction(...readTerm(answer))
    if (expected[0] !== value[0] || expected[1] !== value[1])
      throw new RangeError('Yazdığın sonuç toplamla uyuşmuyor. Sonucu silip işlemi tekrar dene.')
  }

  const operation = { terms, value }
  const solution = solve(operation)
  if (!Number.isSafeInteger(solution.common) || !Number.isSafeInteger(solution.total))
    throw new RangeError('Ortak payda veya toplam çok büyük. Daha küçük sayılarla dene.')
  return {
    expression: terms.map(formatFraction).join(' + '),
    result: formatFraction(value),
    levels: writeFromTemplate(operation, solution),
    common: solution.common,
    total: solution.total
  }
}
