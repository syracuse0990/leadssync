// The only instructions accepted from a draft are decimal arithmetic operations.
// Resolve variable names when compiling, then supply numeric values on each run.
type Expression = (values: Record<string, number>) => number

export function decimal(value: string) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value) || Math.abs(Number(value)) > 1e12) {
    throw Error('Enter a decimal number between −1 trillion and 1 trillion.')
  }
  return Number(value)
}

export function compileFormula(source: string, variables: string[]): Expression {
  if (!source.length || source.length > 240) throw Error('Use a formula of 1 to 240 characters.')
  const names = new Set(variables)
  let pos = 0
  let references = 0
  const invalid = () => Error('Use numbers, field IDs, + − * / and matching parentheses.')
  function peek() {
    while (source[pos] === ' ') pos++
    return source[pos]
  }
  function operand(depth: number): Expression {
    let sign = 1
    while (peek() === '-' || peek() === '+') {
      if (source[pos++] === '-') sign *= -1
    }
    if (peek() === '(') {
      if (depth >= 8) throw Error('Use at most eight levels of parentheses.')
      pos++
      const group = sum(depth + 1)
      if (peek() !== ')') throw invalid()
      pos++
      return (values) => sign * group(values)
    }
    const token = /^(?:[a-z][a-zA-Z0-9]*|\d+\.?\d*|\.\d+)/.exec(source.slice(pos))?.[0]
    if (!token) throw invalid()
    pos += token.length
    if (/^[a-z]/.test(token)) {
      if (!names.has(token)) throw Error('The formula can use only numeric field IDs.')
      references++
      return (values) => sign * values[token]
    }
    const n = sign * decimal(token)
    return () => n
  }
  function product(depth: number): Expression {
    let left = operand(depth)
    while (peek() === '*' || peek() === '/') {
      const op = source[pos++],
        previous = left,
        right = operand(depth)
      left = (values) => {
        const divisor = right(values)
        if (op === '/' && divisor === 0)
          throw Error('A divisor is zero. Check the values and try again.')
        return op === '/' ? previous(values) / divisor : previous(values) * divisor
      }
    }
    return left
  }
  function sum(depth: number): Expression {
    let left = product(depth)
    while (peek() === '+' || peek() === '-') {
      const op = source[pos++],
        previous = left,
        right = product(depth)
      left = (values) =>
        op === '+' ? previous(values) + right(values) : previous(values) - right(values)
    }
    return left
  }
  const result = sum(0)
  if (peek() !== undefined) throw invalid()
  if (!references) throw Error('Include a numeric field ID in the formula.')
  return (values) => {
    const n = result(values)
    if (!Number.isFinite(n)) throw Error('The result is outside the supported range.')
    return n
  }
}
