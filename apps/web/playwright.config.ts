import { defineConfig } from '@playwright/test'

// This suite creates persistent records. Only run it against a local development database.
const target = new URL(process.env.BASE_URL ?? 'http://127.0.0.1:5173')
if (
  !['http:', 'https:'].includes(target.protocol) ||
  !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
  target.href !== target.origin + '/'
) {
  throw new Error('BASE_URL must point to the root of a local Vite server, e.g. http://127.0.0.1:5173')
}

export default defineConfig({
  testDir: './e2e',
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: target.origin,
    browserName: 'chromium',
    channel: 'chrome',
    serviceWorkers: 'block',
  },
})
