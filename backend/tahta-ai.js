import { readFileSync } from 'node:fs'

const { levels: SAMPLE_LEVELS } = JSON.parse(
  readFileSync(new URL('../docs/tek-tahta.json', import.meta.url), 'utf8')
)
const LEVELS = ['basic', 'standard', 'advanced']

const NUMBER = String.raw`\d{1,3}(?:[ \t]+\d{1,3}/\d{1,3}|[ \t]*/[ \t]*\d{1,3})?`
const NOT_AFTER_OPERATOR = String.raw`(?<![\d)][ \t]*[×x*·÷/−-][ \t]*|\d|\d[.,])`
const NOT_BEFORE_OPERATOR = String.raw`(?!\d|[.,]\d|[ \t]*[×x*·÷/−]|[ \t]*-[ \t]*\d)`
const TERM = `${NOT_AFTER_OPERATOR}${NUMBER}${NOT_BEFORE_OPERATOR}`
const SUM = String.raw`${TERM}(?:[ \t]*\+[ \t]*${TERM})*`
const STATEMENT = new RegExp(String.raw`${SUM}(?:[ \t]*=[ \t]*${SUM})*`, 'g')

export class TahtaAiError extends Error {
  constructor(code) {
    super(code)
    this.name = 'TahtaAiError'
    this.code = code
  }
}

function parseTerm(term) {
  const numbers = term.match(/\d+/g).map(Number)
  if (numbers.length === 1) return [numbers[0], 1]
  const [numerator, denominator] = numbers.slice(-2)
  const whole = numbers.length === 3 ? numbers[0] : 0
  return [whole * denominator + numerator, denominator]
}

const add = ([a, b], [c, d]) => [a * d + c * b, b * d]
const equal = ([a, b], [c, d]) => b !== 0 && d !== 0 && a * d === c * b

function parseStatements(text) {
  return (text.match(STATEMENT) ?? []).map(statement =>
    statement.split('=').map(side => {
      const terms = side.split('+').map(parseTerm)
      return { terms, value: terms.reduce(add), isFractionSum: terms.length > 1 && side.includes('/') }
    })
  )
}

const fractionSums = statements => statements.flat().filter(side => side.isFractionSum)

export function parseOperation(text) {
  const sums = fractionSums(parseStatements(text))
  if (sums.length === 0 || sums.some(({ value }) => value[1] === 0))
    throw new TahtaAiError('no_fraction_sum')
  if (!sums.every(({ value }) => equal(value, sums[0].value)))
    throw new TahtaAiError('conflicting_sums')
  return { terms: sums[0].terms, value: sums[0].value }
}

function isValidLevel(text, { terms, value }) {
  const statements = parseStatements(text)
  const mentioned = statements.flat().flatMap(side => side.terms)
  return (
    statements.every(sides => sides.every(side => equal(side.value, sides[0].value))) &&
    fractionSums(statements).every(sum => equal(sum.value, value)) &&
    terms.every(([a, b]) => mentioned.some(([c, d]) => a === c && b === d)) &&
    statements.some(
      sides => sides.some(side => side.isFractionSum) && sides.some(side => side.terms.length === 1)
    )
  )
}

export function areLevelsValid(levels, operation) {
  const texts = LEVELS.map(level => levels?.[level])
  return (
    texts.every(text => typeof text === 'string' && isValidLevel(text, operation)) &&
    new Set(texts.map(text => text.trim())).size === LEVELS.length
  )
}

export async function readBoard() {
  return { text: '', needsReview: true }
}

export async function generateLevels(text) {
  parseOperation(text)
  return { levels: { ...SAMPLE_LEVELS }, source: 'sample' }
}
