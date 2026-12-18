import { compileFormula, decimal } from './formula'

export type Field = {
  id: string
  label: string
  type: 'text' | 'number' | 'select' | 'checkbox' | 'date'
  options: string[]
  required: boolean
}

export type Values = Record<string, string>

export type AppSpec = {
  kind: 'tracker' | 'calculator' | 'form'
  title: string
  subtitle: string
  accent: string
  action: string
  fields: Field[]
  records: Values[]
  formula: string
  resultLabel: string
}

function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Check the app definition.')
  return v as Record<string, unknown>
}
function str(value: unknown, field: string, max: number, required = true) {
  if (typeof value !== 'string') throw Error('Check the ' + field + '.')
  const text = value.trim()
  if (
    (required && !text) ||
    text.length > max * 2 ||
    Array.from(text).length > max ||
    /[\p{Cc}]/u.test(text.replace(/[\n\r\t]/g, ''))
  )
    throw Error('Use ' + (required ? '1' : '0') + ' to ' + max + ' characters for ' + field + '.')
  return text
}
function parseField(raw: unknown): Field {
  const input = object(raw)
  const id = str(input.id, 'field ID', 32)
  if (!/^[a-z][a-zA-Z0-9]*$/.test(id) || id === 'constructor' || id === 'prototype')
    throw Error('Use a field ID starting with a lowercase letter followed by letters and numbers.')
  const { type, required } = input
  if (
    (type !== 'text' &&
      type !== 'number' &&
      type !== 'checkbox' &&
      type !== 'select' &&
      type !== 'date') ||
    typeof required !== 'boolean'
  )
    throw Error('Choose a field type and whether it is required.')
  const label = str(input.label, 'field label', 60)
  const choices = input.options ?? []
  if (
    !Array.isArray(choices) ||
    (type === 'select' ? choices.length < 2 || choices.length > 10 : choices.length !== 0)
  )
    throw Error('Use 2 to 10 choices for a select field. Leave the choices empty for other fields.')
  const options = choices.map((v) => str(v, 'choice', 60))
  if (new Set(options).size !== options.length) throw Error('Give each choice a unique name.')
  return { id, type, label, required, options }
}

function date(input: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(input) || input.startsWith('0000')) return false
  const d = new Date(input + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === input
}

export function parseValues(fields: Field[], raw: unknown, submitting = false): Values {
  const body = object(raw)
  return Object.fromEntries(
    fields.map((f) => {
      const v = Object.hasOwn(body, f.id) ? body[f.id] : ''
      let value = str(v, f.label, 160, false)
      if (submitting && f.required && (!value || (f.type === 'checkbox' && value !== 'true')))
        throw Error('Complete the required field “' + f.label + '”.')
      if (f.type === 'checkbox' && !value) value = 'false'
      if (value) {
        if (f.type === 'number') decimal(value)
        if (f.type === 'date' && !date(value)) throw Error('Use a valid date in YYYY-MM-DD format.')
        if (f.type === 'select' && !f.options.includes(value))
          throw Error('Choose a listed option for “' + f.label + '”.')
        if (f.type === 'checkbox' && value !== 'true' && value !== 'false')
          throw Error('Use true or false for checkboxes.')
      }
      return [f.id, value]
    }),
  )
}

// Project only supported keys. Incoming definitions may originate from another
// client or a model. They cannot supply event handlers, markup, URLs or scripts.
export function parseSpec(raw: unknown): AppSpec {
  const input = object(raw)
  const kind = input.kind
  if (kind !== 'tracker' && kind !== 'calculator' && kind !== 'form')
    throw Error('Choose a supported app type.')
  const title = str(input.title, 'app title', 80)
  const subtitle = str(input.subtitle ?? '', 'subtitle', 180, false)
  const action = str(input.action, 'button label', 40)
  const accent = str(input.accent, 'accent color', 7)
  if (!/^#[0-9a-fA-F]{6}$/.test(accent)) throw Error('Choose an accent color in #RRGGBB format.')
  if (!Array.isArray(input.fields) || !input.fields.length || input.fields.length > 8)
    throw Error('Use 1 to 8 fields.')
  const fields = input.fields.map(parseField)
  if (new Set(fields.map((f) => f.id)).size !== fields.length)
    throw Error('Give each field a unique ID.')
  const rows = input.records ?? []
  if (!Array.isArray(rows) || rows.length > 24) throw Error('Use up to 24 starting records.')
  const records = rows.map((row) => parseValues(fields, row))
  const formula = str(input.formula ?? '', 'formula', 240, kind === 'calculator')
  const resultLabel = str(input.resultLabel ?? '', 'result label', 60, kind === 'calculator')
  if (kind === 'calculator')
    compileFormula(
      formula,
      fields.filter((f) => f.type === 'number').map((f) => f.id),
    )
  return {
    kind,
    title,
    subtitle,
    action,
    accent,
    fields,
    records,
    formula: kind === 'calculator' ? formula : '',
    resultLabel: kind === 'calculator' ? resultLabel : '',
  }
}
