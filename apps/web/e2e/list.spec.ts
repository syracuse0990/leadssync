import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const demoModule = '/demo/website-redesign/general/'
const heroTask = demoModule + 'tasks/web-18'

test('List opens task pages in this tab and creates tasks in a wide dialog', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/demo')
  const list = button(page, 'List')
  const row = button(page, 'Open Homepage hero concepts')
  const detail = page.getByRole('region', { name: 'Edit task WEB-18', exact: true })
  await list.click()
  await row.click()
  await expect(page).toHaveURL(heroTask)
  await expect(detail.getByLabel('Task title')).toHaveValue('Homepage hero concepts')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await expect(page).toHaveURL(heroTask)
  await expect(detail.getByLabel('Task title')).toHaveValue('Homepage hero concepts')
  await page.goBack()
  await expect(page).toHaveURL(demoModule)
  await expect(list).toHaveAttribute('aria-pressed', 'true')
  await expect(row).toBeVisible()

  await page.goForward()
  await detail.getByRole('button', { name: 'Back to project' }).click()
  await expect(list).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Create task in To do').click()
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await expect(dialog).toBeVisible()
  const bounds = (await dialog.boundingBox())!
  expect(bounds.width).toBeGreaterThanOrEqual(1150)
  expect(bounds.x).toBeGreaterThan(0)
  expect(bounds.x + bounds.width).toBeLessThan(1440)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(demoModule)
  await expect(row).toBeVisible()
})

test('leaving a task protects edits from browser Back and sidebar navigation', async ({ page }) => {
  await page.goto('/demo')
  await button(page, 'List').click()
  await button(page, 'Open Homepage hero concepts').click()
  const title = page.getByLabel('Task title')
  await title.fill('Unsaved edits')
  await page.goBack()
  const discard = page.getByRole('dialog', { name: 'Discard changes?' })
  await expect(discard).toBeVisible()
  await expect(page).toHaveURL(heroTask)
  await button(page, 'Keep editing').click()
  await expect(title).toHaveValue('Unsaved edits')
  await button(page, 'Dashboard').click()
  await expect(discard).toBeVisible()
  await button(page, 'Keep editing').click()
  await page.goBack()
  await button(page, 'Discard').click()
  await expect(page).toHaveURL(demoModule)
  await expect(button(page, 'List')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Open Homepage hero concepts')).toBeVisible()
})

test('a direct task URL works without a prior project history entry', async ({ page }) => {
  await page.goto('/demo/tasks/web-18')
  await expect(page).toHaveURL(heroTask)
  await page.getByLabel('Task title').fill('Direct link edits')
  await button(page, 'Save changes').click()
  await expect(page).toHaveURL(demoModule)
  await expect(button(page, 'Open Direct link edits')).toBeVisible()
  await page.goto('/demo/tasks/unknown')
  await expect(page.getByRole('heading', { name: 'Task unavailable' })).toBeVisible()
  await expect(page.getByLabel('Task title')).toHaveCount(0)
  await button(page, 'Back to workspace').click()
  await expect(page).toHaveURL(demoModule)
})

test('a required column is enforced on new tasks and saves inline changes', async ({ page }) => {
  const headers = { 'X-LeadsSync': '1' }
  const account = await page.request.post('/api/register', {
    headers,
    data: {
      name: 'Alex Cruz',
      workspaceName: 'Launch Studio',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
    },
  })
  expect(account.ok()).toBeTruthy()
  const project = await page.request.post('/api/projects', {
    headers,
    data: { name: 'Product launch', key: 'PL', color: '#7761e7', description: '' },
  })
  expect(project.ok()).toBeTruthy()
  await page.goto('/app')
  await button(page, 'List').click()
  await button(page, 'Add column').click()
  const dialog = page.getByRole('dialog')
  await button(page, 'Use Budget suggestion').click()
  await dialog.getByLabel('Mark as required').check()
  await dialog.getByRole('button', { name: 'Add column' }).click()
  await expect(dialog).toBeHidden()

  await button(page, 'Create task in To do').click()
  await dialog.getByLabel('Task title').fill('Print brochures')
  const budget = dialog.getByRole('spinbutton', { name: 'Budget' })
  await button(page, 'Create task').click()
  await expect(budget).toBeFocused()
  await budget.fill('350')
  await button(page, 'Create task').click()
  const cell = page.getByLabel('Budget for Print brochures')
  await expect(cell).toHaveValue('350')
  await cell.fill('425.50')
  await cell.press('Enter')
  await expect(cell).toBeEnabled()
  await page.reload()
  await expect(cell).toHaveValue('425.50')
})

test('drag onto a parent, collapse its subtasks and unnest on a status header', async ({ page }) => {
  await page.goto('/demo')
  await button(page, 'List').click()
  const child = button(page, 'Open Write product page copy')
  const subtasks = button(page, 'Subtasks of Homepage hero concepts')
  await child.dragTo(button(page, 'Open Homepage hero concepts'))
  await subtasks.click()
  await expect(child).toBeHidden()
  await subtasks.click()
  await expect(child).toHaveAttribute('title', 'Subtask of Homepage hero concepts')

  const progress = page.getByRole('region', { name: 'In progress', exact: true })
  await child.dragTo(progress.getByRole('button', { name: /^In progress/ }))
  await expect(subtasks).toHaveCount(0)
  await page.reload()
  await expect(progress.getByRole('button', { name: 'Open Write product page copy' })).toBeVisible()
  await expect(subtasks).toHaveCount(0)
})
