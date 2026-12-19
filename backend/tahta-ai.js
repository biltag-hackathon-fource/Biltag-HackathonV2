import { readFileSync } from 'node:fs'

const { levels: SAMPLE_LEVELS } = JSON.parse(
  readFileSync(new URL('../docs/tek-tahta.json', import.meta.url), 'utf8')
)
const LEVELS = ['basic', 'standard', 'advanced']

const TOKEN = new RegExp(
  [
    String.raw`(?<!\d)\d{1,3}[ \t]+\d+/\d+`,
    String.raw`\d+[ \t]*/[ \t]*\d+`,
    String.raw`\d+[.,]\d+(?!\d|[ \t]*/)`,
    String.raw`\d+`,
    String.raw`(?<!\p{L})[xX](?!\p{L})`,
    String.raw`[ \t]+`,
    String.raw`[^]`
  ].join('|'),
  'gu'
)
const DIVISION_COLON = /(?<=[\d)]):(?=[\d(])|(?<=[\d)][ \t]+):(?=[ \t]+[\d(])/g
const BREAK = ''
const SYMBOLS = { '−': '-', '–': '-', '·': '×', x: '×', X: '×', '/': '÷' }
const PRECEDENCE = { '+': 1, '-': 1, '×': 2, '*': 2, '÷': 2 }
const OPERATIONS = {
  '+': ([a, b], [c, d]) => fraction(a * d + c * b, b * d),
  '-': ([a, b], [c, d]) => fraction(a * d - c * b, b * d),
  '×': ([a, b], [c, d]) => fraction(a * c, b * d),
  '*': ([a, b], [c, d]) => fraction(a * c, b * d),
  '÷': ([a, b], [c, d]) => fraction(a * d, b * c)
}

export class TahtaAiError extends Error {
  constructor(code) {
    super(code)
    this.name = 'TahtaAiError'
    this.code = code
  }
}

const isNumber = token => /^\d/.test(token)
const isFraction = token => isNumber(token) && token.includes('/')
const isDecimal = token => /[.,]/.test(token)
const isDash = token => token === '-' || token === '*'
const isDefined = ([, denominator]) => denominator !== 0
const equal = (left, right) => isDefined(left) && left[0] === right[0] && left[1] === right[1]

function fraction(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0)
    return [0, 0]
  let [divisor, rest] = [Math.abs(denominator), Math.abs(numerator)]
  while (rest) [divisor, rest] = [rest, divisor % rest]
  if (denominator < 0) divisor = -divisor
  return [numerator / divisor, denominator / divisor]
}

function parseNumber(token) {
  const digits = token.match(/\d+/g)
  if (isDecimal(token)) return [Number(digits.join('')), 10 ** digits[1].length]
  if (digits.length === 1) return [Number(digits[0]), 1]
  const [whole, numerator, denominator] = [0, ...digits.map(Number)].slice(-3)
  return [whole * denominator + numerator, denominator]
}

function splitBy(tokens, isSeparator) {
  const groups = [[]]
  for (const token of tokens) {
    if (isSeparator(token)) groups.push([])
    else groups.at(-1).push(token)
  }
  return groups
}

function breakUnmatchedParentheses(tokens) {
  const result = [...tokens]
  let open = []
  const breakOpen = () => {
    for (const index of open) result[index] = BREAK
    open = []
  }
  tokens.forEach((token, index) => {
    if (token === '(') open.push(index)
    else if (token === ')' && open.pop() === undefined) result[index] = BREAK
    else if (token === '=' || token === BREAK) breakOpen()
  })
  breakOpen()
  return result
}

function trimDashes(run) {
  const start = run.findIndex(token => !isDash(token))
  return start < 0 ? [] : run.slice(start, run.findLastIndex(token => !isDash(token)) + 1)
}

function parseRuns(text) {
  const tokens = (text.replaceAll('**', '').replace(/\s*\n\s*=/g, ' =').match(TOKEN) ?? [])
    .filter(token => !/^[ \t]+$/.test(token))
    .map(token => SYMBOLS[token] ?? token)
    .map(token => (isNumber(token) || /^[-+×*÷=()]$/.test(token) ? token : BREAK))
  const separated = tokens.flatMap((token, index) => {
    const startsOperand = isNumber(token) || token === '('
    const previous = tokens[index - 1] ?? BREAK
    return startsOperand && (isNumber(previous) || previous === ')') ? [BREAK, token] : [token]
  })
  return splitBy(breakUnmatchedParentheses(separated), token => token === BREAK).map(trimDashes).filter(run => run.length > 0)
}

function evaluate(tokens) {
  const values = []
  const operators = []
  let expectsOperand = true
  const applyLast = () => {
    const right = values.pop()
    const left = values.pop()
    values.push(OPERATIONS[operators.pop()](left, right))
  }
  for (const [index, token] of tokens.entries()) {
    if (isNumber(token)) {
      values.push(fraction(...parseNumber(token)))
      expectsOperand = false
    } else if (token === '(') {
      operators.push(token)
    } else if (token === ')') {
      if (expectsOperand) return null
      while (operators.at(-1) !== '(') applyLast()
      operators.pop()
    } else {
      if (expectsOperand) {
        const isSign = token === '-' && (index === 0 || tokens[index - 1] === '(')
        if (!isSign) return null
        values.push([0, 1])
      }
      while (PRECEDENCE[operators.at(-1)] >= PRECEDENCE[token]) applyLast()
      operators.push(token)
      expectsOperand = true
    }
  }
  if (expectsOperand) return null
  while (operators.length > 0) applyLast()
  return values[0]
}

function parseEquations(text) {
  return parseRuns(text.replace(DIVISION_COLON, '÷'))
    .map(run => splitBy(run, token => token === '=').filter(side => side.length > 0))
    .filter(sides => sides.length > 1)
    .map(sides => sides.map(tokens => ({ tokens, value: evaluate(tokens) })))
}

function findFractionSums(runs) {
  return runs
    .flatMap(run => splitBy(run, token => ['=', '(', ')'].includes(token)))
    .map(segment => segment.slice(segment[0] === '+' ? 1 : 0, segment.at(-1) === '+' ? -1 : undefined))
    .filter(
      segment =>
        segment.length > 1 &&
        segment.length % 2 === 1 &&
        segment.some(isFraction) &&
        segment.every((token, index) => (index % 2 === 0 ? isNumber(token) && !isDecimal(token) : token === '+'))
    )
    .map(segment => ({ terms: segment.filter(isNumber).map(parseNumber), value: evaluate(segment) }))
}

const isConsistent = sides => sides.every(({ value }) => equal(value, sides[0].value))

export function parseOperation(text) {
  const sums = findFractionSums(parseRuns(text))
  if (sums.length === 0 || !sums.every(({ value }) => isDefined(value)))
    throw new TahtaAiError('no_fraction_sum')
  if (!sums.every(({ value }) => equal(value, sums[0].value)))
    throw new TahtaAiError('conflicting_sums')
  return sums[0]
}

export function assertBoardResults(text) {
  const equations = parseEquations(text).map(sides => sides.filter(({ value }) => value))
  if (!equations.every(isConsistent)) throw new TahtaAiError('wrong_result')
}

function isValidLevel(text, { terms, value }) {
  const runs = parseRuns(text)
  const equations = parseEquations(text)
  const mentioned = runs.flat().filter(isNumber).map(parseNumber)
  return (
    equations.every(sides => sides.every(side => side.value) && isConsistent(sides)) &&
    findFractionSums(runs).every(sum => equal(sum.value, value)) &&
    terms.every(([a, b]) => mentioned.some(([c, d]) => a === c && b === d)) &&
    equations.some(
      sides =>
        equal(sides[0].value, value) &&
        sides.some(({ tokens }) => tokens.includes('+')) &&
        sides.some(({ tokens }) => tokens.length === 1)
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
  try {
    parseOperation(text)
  } catch (error) {
    if (error.code === 'conflicting_sums') assertBoardResults(text)
    throw error
  }
  assertBoardResults(text)
  return { levels: { ...SAMPLE_LEVELS }, source: 'sample' }
}
