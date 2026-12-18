import { describe, expect, it } from 'vitest'
import { compileFormula, decimal } from './formula'
import { parseSpec, parseValues } from './spec'
import { template } from './templates'

describe('Make app definitions', () => {
  it('accepts each template without mutating it or sharing seed data', () => {
    for (const kind of ['tracker', 'calculator', 'form'] as const) {
      const spec = template(kind)
      const draft = parseSpec(spec)
      expect(draft).toEqual(spec)
      draft.fields[0].label = 'Edited'
      draft.records.push({})
      expect(spec).toEqual(template(kind))
    }
  })
  it('allows only schema fields in records, fields and the definition', () => {
    const spec = template('tracker')
    const data = parseSpec({
      ...spec,
      hidden: true,
      fields: spec.fields.map((f) => ({ ...f, secret: 'x' })),
      records: [{ project: '  Welcome   ', stage: 'Ready', token: 'x' }],
    })
    expect(data).not.toHaveProperty('hidden')
    expect(data.fields).toEqual(spec.fields)
    expect(data.records[0]).toEqual({ project: 'Welcome', stage: 'Ready', lead: '', due: '' })
    for (const id of ['prototype', 'constructor', '__proto__', 'Full name', 'script()', 'İ'])
      expect(() => parseSpec({ ...spec, fields: [{ ...spec.fields[0], id }] })).toThrow()
  })
  it('rejects unsupported types, invalid colors, duplicate identifiers and oversized specs', () => {
    const spec = template('tracker')
    const invalid = [
      { kind: 'script' },
      { accent: 'url(https://example.org)' },
      { accent: '#123' },
      { title: '   ' },
      { fields: [] },
      { fields: [spec.fields[0], spec.fields[0]] },
      { fields: [{ ...spec.fields[0], required: 'false' }] },
      { fields: [{ ...spec.fields[0], type: 'link' }] },
      { fields: [{ ...spec.fields[1], options: ['A', 'A'] }] },
      { fields: Array.from({ length: 9 }, (_, i) => ({ ...spec.fields[0], id: 'f' + i })) },
      { records: Array(25).fill({}) },
      { records: [{ project: 'x'.repeat(161) }] },
    ]
    for (const patch of invalid) expect(() => parseSpec({ ...spec, ...patch })).toThrow()
    expect(parseSpec({ ...spec, title: '🌳'.repeat(80) }).title).toBe('🌳'.repeat(80))
    expect(() => parseSpec({ ...spec, title: '🌳'.repeat(81) })).toThrow()
  })
  it('validates dates, selects and required values while allowing blank defaults', () => {
    const { fields } = template('tracker')
    expect(parseValues(fields, { due: '2024-02-29' }).due).toBe('2024-02-29')
    for (const bad of [
      { due: '2024-02-30' },
      { due: '2024-2-1' },
      { due: '0000-11-20' },
      { stage: 'Unknown' },
    ])
      expect(() => parseValues(fields, bad)).toThrow()
    expect(() => parseValues(fields, { project: '   ', stage: 'Ready' }, true)).toThrow()
    const checkbox = [{ ...template('form').fields[3], required: true }]
    expect(parseValues(checkbox, {}).followUp).toBe('false')
    expect(() => parseValues(checkbox, { followUp: 'false' }, true)).toThrow()
    expect(() => parseValues(checkbox, { followUp: 'ok' })).toThrow()
    expect(parseValues(checkbox, { followUp: 'true' }, true).followUp).toBe('true')
  })
})
describe('Make formula language', () => {
  it('uses decimal inputs, normal arithmetic precedence and unary signs', () => {
    expect(
      compileFormula('price * (1 - discount / 100) + .5', ['price', 'discount'])({
        price: 100,
        discount: 12,
      }),
    ).toBe(88.5)
    expect(compileFormula('baseRate / -2 + +3. * -(1 + 2)', ['baseRate'])({ baseRate: 8 })).toBe(-13)
    expect(compileFormula('a - a - a', ['a'])({ a: 3 })).toBe(-3)
    expect(compileFormula('a / a / a', ['a'])({ a: 5 })).toBe(0.2)
    expect(decimal('+0001.5')).toBe(1.5)
  })
  it('rejects code, implicit multiplication, unknown fields, unbounded numbers and excessive nesting', () => {
    for (const text of [
      '',
      '1',
      'name+1',
      'a.b',
      'a.constructor',
      'a = 4',
      'a[0]',
      'a ** 2',
      'a + alert(1)',
      'a \n * 4',
      'a * 1e9',
      'a + 1234567890123',
      'a..2',
      '3a',
      'a(5)',
      '(a+3',
      'a) + 4',
      'a +',
      '()',
      '('.repeat(9) + 'a' + ')'.repeat(9),
      'a'.repeat(241),
    ])
      expect(() => compileFormula(text, ['a'])).toThrow()
    for (const input of ['.', 'Infinity', 'NaN', '3e4', '1..2', '-0x20', ' 8', '1000000000001'])
      expect(() => decimal(input)).toThrow()
    const spec = template('calculator')
    expect(() =>
      parseSpec({ ...spec, fields: spec.fields.map((f) => ({ ...f, type: 'text' })) }),
    ).toThrow()
  })
  it('treats division by zero as a recoverable calculation error', () => {
    const evaluate = compileFormula('fees / people', ['fees', 'people'])
    expect(() => evaluate({ fees: 3, people: 0 })).toThrow(/zero/)
    expect(evaluate({ fees: 3, people: 2 })).toBe(1.5)
  })
})
