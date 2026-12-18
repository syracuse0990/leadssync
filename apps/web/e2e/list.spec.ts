import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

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
