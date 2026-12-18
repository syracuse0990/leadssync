import { describe, expect, it } from 'vitest'
import type { CustomColumn } from '../types'
import { parseChoices, validateColumnValue } from './validation'

function column(type: CustomColumn['type']): CustomColumn {
  return { id: 'id', name: 'Review', type, required: true, options: ['Pending', 'Approved'] }
}

describe('custom column values', () => {
  it('cleans dropdown choices while preserving the order and spelling of the first occurrence', () => {
    expect(parseChoices('  Pending \r\n Approved\n\n PENDING\n')).toEqual(['Pending', 'Approved'])
    expect(validateColumnValue(column('dropdown'), ' Pending ')).toBe('')
    expect(validateColumnValue(column('dropdown'), 'pending')).toBeTruthy()
  })

  it('distinguishes an explicit No from a required field left blank', () => {
    const checkbox = column('checkbox')
    expect(validateColumnValue(checkbox, 'false')).toBe('')
    expect(validateColumnValue(checkbox, 'true')).toBe('')
    expect(validateColumnValue(checkbox, '')).toBeTruthy()
    expect(validateColumnValue(checkbox, ' ', false)).toBe('')
  })

  it('only allows HTTP and HTTPS links with valid hosts', () => {
    for (const invalid of [
      'javascript:alert(1)',
      'data:text/plain,hello',
      '//example.com',
      'https://',
      'http://a b',
    ]) {
      expect(validateColumnValue(column('link'), invalid)).toBeTruthy()
    }
    expect(validateColumnValue(column('link'), 'https://example.org/path?test=true')).toBe('')
    expect(validateColumnValue(column('link'), 'HTTP://example.org')).toBe('')
  })

  it('validates real dates, finite numbers and email domains', () => {
    expect(validateColumnValue(column('date'), '2028-02-29')).toBe('')
    expect(validateColumnValue(column('date'), '2027-02-29')).toBeTruthy()
    expect(validateColumnValue(column('number'), '-12.5')).toBe('')
    expect(validateColumnValue(column('number'), '1e999')).toBeTruthy()
    expect(validateColumnValue(column('number'), '0x20')).toBeTruthy()
    expect(validateColumnValue(column('email'), 'account+tag@example.com')).toBe('')
    expect(validateColumnValue(column('email'), 'admin@-example.com')).toBeTruthy()
  })
})
