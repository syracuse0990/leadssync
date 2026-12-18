import { test, expect, type Page } from '@playwright/test'
import type { Snapshot } from '../src/types'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const overview = (page: Page) => page.getByRole('region', { name: 'Project overview' })
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Project views' })

test('sidebar opens a project summary and keeps person details when returning from a task', async ({
  page,
}) => {
  await page.goto('/demo/website-redesign/general/')
  await button(page, 'Collapse Website Redesign').click()
  await expect(page).toHaveURL('/demo/website-redesign/general/')
  await button(page, 'Website Redesign').click()
  const path = '/demo/website-redesign/'
  await expect(page).toHaveURL(path)
  await expect(button(page, 'Website Redesign')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('link', { name: 'General' })).not.toHaveAttribute('aria-current', 'page')
  await expect(overview(page)).toBeVisible()
  await expect(tabs(page)).toHaveCount(0)
  await page.reload()
  await expect(overview(page)).toBeVisible()
  const counts = page.getByRole('region', { name: 'Task counts' })
  await expect(counts.getByRole('button')).toHaveText([
    'Open tasks10',
    'Completed4',
    'Overdue0',
    'Unassigned0',
  ])
  await counts.getByRole('button', { name: /Open tasks/ }).click()
  await expect(counts.getByRole('region', { name: 'Open tasks' }).locator('.po-task-title')).toHaveCount(
    10,
  )
  await button(page, 'Close task list').click()
  const people = page.getByRole('region', { name: 'People', exact: true })
  await button(page, 'Tasks for Alex Morgan').click()
  await button(page, 'Commented on (2)').click()
  await expect(people.locator('.po-task-title')).toHaveCount(2)
  const discussed = people.locator('.po-task-list button').first()
  const title = await discussed.locator('strong').innerText()
  await discussed.click()
  await expect(page).toHaveURL(/\/demo\/website-redesign\/general\/tasks\/web-\d+$/)
  await expect(page.getByLabel('Task title')).toHaveValue(title)
  await button(page, 'Back to project').click()
  await expect(page).toHaveURL(path)
  await expect(button(page, 'Commented on (2)')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Open module General').click()
  await expect(page).toHaveURL(path + 'general/')
  await button(page, 'Overview of Website Redesign').click()
  await expect(overview(page)).toBeVisible()
})

test('project settings persist across renames without affecting another project', async ({
  page,
  browser,
  baseURL,
}) => {
  const headers = { 'X-LeadsSync': '1' }
  const user = { email: crypto.randomUUID() + '@example.test', password: crypto.randomUUID() }
  const registration = await page.request.post('/api/register', {
    headers,
    data: { ...user, name: 'Casey Reed', workspaceName: 'Studio' },
  })
  expect(registration.ok()).toBe(true)
  for (const [name, key] of [
    ['Client portal', 'PORT'],
    ['Mobile', 'APP'],
  ]) {
    const response = await page.request.post('/api/projects', {
      headers,
      data: { name, key, color: '#7761e7', description: '' },
    })
    expect(response.ok()).toBe(true)
  }
  await page.goto('/client-portal/')
  await expect(overview(page)).toBeVisible()
  await expect(overview(page)).toContainText('No tasks')
  await button(page, 'Project settings').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Project name').fill('Customer Portal')
  await dialog.getByLabel('Description').fill('A shared home for client requests.')
  await dialog.getByRole('button', { name: 'Timeline', exact: true }).click()
  await dialog.getByRole('button', { name: 'Calendar', exact: true }).click()
  await dialog.getByRole('combobox', { name: 'Default view' }).selectOption('List')
  await button(page, 'Save changes').click()
  const path = '/customer-portal/'
  await expect(page).toHaveURL(path)
  await expect(overview(page)).toContainText('A shared home for client requests.')
  await page.reload()
  await expect(overview(page).getByRole('heading', { name: 'Customer Portal' })).toBeVisible()
  await button(page, 'Add module').click()
  await page.getByLabel('Module name').fill('requests')
  await button(page, 'Create module').click()
  await expect(page).toHaveURL(path + 'requests/')
  await expect(tabs(page).getByRole('button')).toHaveText(['Board', 'List'])
  await expect(button(page, 'List')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Board').click()
  await button(page, 'Add task to To do').click()
  await page.getByLabel('Task title').fill('Review intake form')
  await button(page, 'Create task').click()
  await expect(button(page, 'Open Review intake form')).toBeVisible()
  await button(page, 'Customer Portal').click()
  const filter = page.getByRole('combobox', { name: 'Filter people by module' })
  await expect(button(page, 'Tasks for Casey Reed')).toBeVisible()
  await filter.selectOption({ label: 'General' })
  await expect(button(page, 'Tasks for Casey Reed')).toHaveCount(0)
  await filter.selectOption({ label: 'Requests' })
  await button(page, 'Tasks for Casey Reed').click()
  await expect(button(page, 'Created (1)')).toBeVisible()
  await button(page, 'Mobile').click()
  await expect(overview(page)).toContainText('No tasks')
  await button(page, 'Open module General').click()
  await expect(tabs(page).getByRole('button')).toHaveText(['Board', 'List', 'Timeline', 'Calendar'])
  const snapshot: Snapshot = await (await page.request.get('/api/workspace')).json()
  expect(snapshot.projects.map((p) => p.views)).toEqual([
    ['List', 'Board'],
    ['Board', 'List', 'Timeline', 'Calendar'],
  ])
  const signedOut = await browser.newPage({ baseURL })
  try {
    await signedOut.goto(path)
    await expect(overview(signedOut)).toHaveCount(0)
    await signedOut.getByLabel('Email', { exact: true }).fill(user.email)
    await signedOut.getByLabel('Password', { exact: true }).fill(user.password)
    await button(signedOut, 'Sign in').click()
    await expect(signedOut).toHaveURL(path)
    await expect(overview(signedOut)).toBeVisible()
    await button(signedOut, 'Open module Requests').click()
    await expect(button(signedOut, 'List')).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await signedOut.close()
  }
  await page.goto('/client-portal/')
  await expect(page.getByRole('heading', { name: 'Project unavailable' })).toBeVisible()
})

test('a mobile project link keeps the overview, module and settings in reach', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/demo')
  await button(page, 'Open navigation').click()
  await button(page, 'Website Redesign').click()
  await expect(overview(page)).toBeVisible()
  await expect(page.getByRole('complementary')).toBeHidden()
  await button(page, 'Project settings').click()
  await page.getByLabel('Project name').fill('New site')
  await button(page, 'Save changes').click()
  await expect(page).toHaveURL('/demo/new-site/')
  await button(page, 'Open module General').click()
  await expect(page).toHaveURL('/demo/new-site/general/')
  await button(page, 'Overview of New site').click()
  await expect(overview(page)).toBeVisible()
})
