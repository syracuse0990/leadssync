import type { CustomColumn } from '../types'

export function parseChoices(lines: string) {
  const seen = new Set<string>()
  return lines
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((choice) => {
      const key = choice.toLowerCase()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
}

function validEmail(value: string) {
  const [local, host] = value.split('@')
  return (
    value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9.-]+$/.test(value) &&
    !local.startsWith('.') &&
    !local.endsWith('.') &&
    !local.includes('..') &&
    host.includes('.') &&
    host
      .split('.')
      .every(
        (part) => part.length > 0 && part.length <= 63 && !part.startsWith('-') && !part.endsWith('-'),
      )
  )
}

export function validateColumnValue(column: CustomColumn, raw: string, required = column.required) {
  const value = raw.trim()
  if (!value) return required ? `${column.name} is required.` : ''
  if ([...value].length > 2048) return 'Use at most 2,048 characters.'

  switch (column.type) {
    case 'checkbox':
      if (value !== 'true' && value !== 'false') return 'Choose Yes or No.'
      break
    case 'dropdown':
      if (!column.options.includes(value)) return 'Choose a listed option.'
      break
    case 'number':
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value)))
        return 'Enter a valid number.'
      break
    case 'date': {
      const date = new Date(value + 'T00:00:00Z')
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        value.startsWith('0000') ||
        !Number.isFinite(date.getTime()) ||
        !date.toISOString().startsWith(value)
      )
        return 'Enter a valid date.'
      break
    }
    case 'email':
      if (!validEmail(value)) return 'Enter a valid email address.'
      break
    case 'link':
      if (!/^https?:\/\/[^/\\\s]\S*$/i.test(value) || !URL.canParse(value))
        return 'Enter a valid http:// or https:// link.'
      break
  }
  return ''
}
