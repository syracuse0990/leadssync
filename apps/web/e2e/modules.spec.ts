import { test, expect, type Page } from '@playwright/test'
import type { Snapshot } from '../src/types'

const general = '/digisaka-mobile/general/'
const login = '/digisaka-mobile/login-page/'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const snapshot = async (page: Page): Promise<Snapshot> =>
  (await page.request.get('/api/workspace')).json()

test('project modules scope task views and canonical links across sign-in, moves and renames', async ({
  page,
  browser,
  baseURL,
}) => {
  const credentials = { email: crypto.randomUUID() + '@example.test', password: crypto.randomUUID() }
  const registration = await page.request.post('/api/register', {
    headers: { 'X-LeadsSync': '1' },
    data: { ...credentials, name: 'Casey Reed', workspaceName: 'Mobile design' },
  })
  expect(registration.ok()).toBe(true)
  await page.goto('/app')
  await page.getByRole('complementary').getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Digisaka Mobile')
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL(general)
  await button(page, 'Add module to Digisaka Mobile').click()
  await page.getByLabel('Module name').fill('Login Page')
  await expect(page.getByRole('dialog')).toContainText(login)
  await button(page, 'Create module').click()
  await expect(page).toHaveURL(login)
  const moduleLink = link(page, 'Login Page')
  await expect(moduleLink).toHaveAttribute('href', login)
  await expect(moduleLink).toHaveAttribute('aria-current', 'page')
  await button(page, 'Collapse Digisaka Mobile').click()
  await expect(moduleLink).toBeHidden()
  await button(page, 'Expand Digisaka Mobile').click()
  await button(page, 'Add task to To do').click()
  await expect(page.getByLabel('Module', { exact: true }).locator('option:checked')).toHaveText(
    'Login Page',
  )
  await page.getByLabel('Task title').fill('Polish the sign-in screen')
  await button(page, 'Create task').click()
  const card = button(page, 'Open Polish the sign-in screen')
  await expect(card).toBeVisible()
  const data = await snapshot(page)
  const task = data.tasks[0]
  expect(task.moduleId).toBe(data.projects[0].modules.find((m) => m.slug === 'login-page')!.id)
  const url = login + 'tasks/' + task.id
  await card.click()
  await expect(page).toHaveURL(url)
  await page.reload()
  await expect(page.getByLabel('Task title')).toHaveValue(task.title)
  await button(page, 'Back to project').click()
  await expect(page).toHaveURL(login)
  await link(page, 'General').click()
  await expect(page).toHaveURL(general)
  await expect(card).toHaveCount(0)
  await button(page, 'List').click()
  await expect(card).toHaveCount(0)
  await moduleLink.click()
  await expect(card).toBeVisible()
  await button(page, 'Manage Login Page').click()
  await expect(button(page, 'Delete module')).toBeDisabled()
  await button(page, 'Cancel').click()

  const signedOut = await browser.newPage({ baseURL })
  try {
    await signedOut.goto(url)
    await expect(signedOut.getByLabel('Task title')).toHaveCount(0)
    await signedOut.getByLabel('Email', { exact: true }).fill(credentials.email)
    await signedOut.getByLabel('Password', { exact: true }).fill(credentials.password)
    await button(signedOut, 'Sign in').click()
    await expect(signedOut.getByLabel('Task title')).toHaveValue(task.title)
    await expect(signedOut).toHaveURL(url)
    await button(signedOut, 'Back to project').click()
    await expect(signedOut).toHaveURL(login)
  } finally {
    await signedOut.close()
  }

  await page.goto('/app/tasks/' + task.id)
  await expect(page).toHaveURL(url)
  await page.getByLabel('Module', { exact: true }).selectOption({ label: 'General' })
  await button(page, 'Save changes').click()
  await expect(page).toHaveURL(general)
  await expect(card).toBeVisible()
  await page.goto(url)
  await expect(page).toHaveURL(general + 'tasks/' + task.id)
  await button(page, 'Back to project').click()
  await button(page, 'Manage General').click()
  await page.getByLabel('Module name').fill('New Requests')
  await button(page, 'Save changes').click()
  await expect(page).toHaveURL('/digisaka-mobile/new-requests/')
  await button(page, 'Project options').click()
  await button(page, 'Project settings').click()
  await page.getByLabel('Project name').fill('Digisaka Pro')
  await button(page, 'Save changes').click()
  await expect(page).toHaveURL('/digisaka-pro/new-requests/')
  await link(page, 'Login Page').click()
  await button(page, 'Manage Login Page').click()
  await button(page, 'Delete module').click()
  await button(page, 'Delete module').click()
  await expect(page).toHaveURL('/digisaka-pro/new-requests/')
  await expect(card).toBeVisible()
  await expect(moduleLink).toHaveCount(0)
  await page.goto('/digisaka-pro/login-page/')
  await expect(page.getByRole('heading', { name: 'Module unavailable' })).toBeVisible()
  await expect(card).toHaveCount(0)
})

test('demo keeps module selection and nested URLs on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/demo')
  await button(page, 'Open navigation').click()
  await button(page, 'Add module to Website Redesign').click()
  await page.getByLabel('Module name').fill('Design Review')
  await button(page, 'Create module').click()
  await expect(page).toHaveURL('/demo/website-redesign/design-review/')
  await page.reload()
  await expect(button(page, 'Open Homepage hero concepts')).toHaveCount(0)
  await button(page, 'Open navigation').click()
  await expect(link(page, 'Design Review')).toHaveAttribute('aria-current', 'page')
  expect(await page.getByRole('complementary').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await link(page, 'General').click()
  await button(page, 'Open Homepage hero concepts').click()
  await expect(page).toHaveURL('/demo/website-redesign/general/tasks/web-18')
})
