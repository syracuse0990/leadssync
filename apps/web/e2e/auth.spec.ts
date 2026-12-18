import { expect, test } from '@playwright/test'

// Simulate email links locally. These tests must never contact a mail provider.
test('password recovery checks confirmation and signs the user in only on a separate login', async ({
  page,
}) => {
  const email = crypto.randomUUID() + '@example.test'
  const password = crypto.randomUUID()
  const token = crypto.randomUUID().replaceAll('-', '').repeat(2)
  const calls: string[] = []
  await page.route('**/api/forgot-password', async (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ email })
    calls.push('forgot')
    await route.fulfill({ status: 204 })
  })
  await page.route('**/api/reset-password', async (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ password, token })
    calls.push('reset')
    await route.fulfill({ status: 204 })
  })
  await page.goto('/login')
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await expect(page).toHaveURL('/forgot')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
  expect(calls).toEqual(['forgot'])

  await page.goto('/reset?token=' + token)
  await expect(page).toHaveURL('/reset')
  await page.getByLabel('New password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password', { exact: true }).fill(crypto.randomUUID())
  await page.getByRole('button', { name: 'Reset password' }).click()
  await expect(page.getByRole('alert')).toContainText('match')
  expect(calls).toEqual(['forgot'])
  await page.getByLabel('Confirm password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Reset password' }).click()
  await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible()
  expect(calls).toEqual(['forgot', 'reset'])
  await page.getByRole('button', { name: 'Back to sign in' }).click()
  await expect(page).toHaveURL('/login')
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
})

test('a verification link only submits its token on explicit confirmation', async ({ page }) => {
  const token = crypto.randomUUID().replaceAll('-', '').repeat(2)
  let verified = false
  await page.route('**/api/verify-email', async (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ token })
    verified = true
    await route.fulfill({ status: 204 })
  })
  await page.goto('/verify?token=' + token)
  await expect(page).toHaveURL('/verify')
  const verify = page.getByRole('button', { name: 'Verify email' })
  await expect(verify).toBeVisible()
  expect(verified).toBe(false)
  await verify.click()
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()
  expect(verified).toBe(true)
})
