import { expect, it } from 'vitest'
import { capitalizeModuleName } from './names'

it.each([
  ['login page', 'Login page'],
  ['  login for iOS  ', '  Login for iOS  '],
  ['2. écran for iOS', '2. Écran for iOS'],
  ['🔐 signIn API', '🔐 SignIn API'],
  ['ßeta API', 'SSeta API'],
  ['SSO settings', 'SSO settings'],
  ['註冊', '註冊'],
  ['123', '123'],
  ['', ''],
])('capitalizes only the first letter of %j', (input, expected) => {
  expect(capitalizeModuleName(input)).toBe(expected)
  expect(capitalizeModuleName(expected)).toBe(expected)
})
