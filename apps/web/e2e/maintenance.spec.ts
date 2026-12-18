import { expect, test, type Page } from '@playwright/test'
import type { Snapshot } from '../src/types'

const headers = { 'X-LeadsSync': '1' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function workspace(page: Page): Promise<Snapshot> {
  const response = await page.request.get('/api/workspace')
  expect(response.ok()).toBeTruthy()
  return response.json()
}

async function register(page: Page, name: string, inviteToken?: string) {
  const response = await page.request.post('/api/register', {
    headers,
    data: {
      name,
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
      workspaceName: 'Design Studio',
      inviteToken,
    },
  })
  expect(response.status()).toBe(204)
}

test('Maintenance controls future project statuses and member access', async ({
  page,
  browser,
  baseURL,
}) => {
  await register(page, 'Alex Cruz')
  const existing = await page.request.post('/api/projects', {
    headers,
    data: { name: 'Existing project', key: 'OLD', color: '#7761e7', description: '' },
  })
  expect(existing.ok()).toBeTruthy()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/app')
  await button(page, 'Expand workspace navigation').click()
  const maintenance = page.getByRole('link', { name: 'Maintenance' })
  const content = page.getByRole('region', { name: 'Maintenance' })
  const dialog = page.getByRole('dialog')

  await test.step('Fill the available width and preserve the clean URL through history', async () => {
    await expect(maintenance).toHaveAttribute('href', '/maintenance')
    await maintenance.click()
    await expect(page).toHaveURL('/maintenance')
    const table = content.getByRole('table', { name: 'Default statuses' })
    await expect(table).toBeVisible()
    const available = await content.evaluate((el) => {
      const style = getComputedStyle(el)
      return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    })
    expect(await table.evaluate((el) => el.clientWidth)).toBeGreaterThanOrEqual(available - 3)
    await page.goBack()
    await expect(page).toHaveURL('/existing-project/general/')
    await page.goForward()
    await expect(page).toHaveURL('/maintenance')
  })

  await test.step('Add, rename and reorder a closed status', async () => {
    await button(page, 'Add status').click()
    await dialog.getByLabel('Status name').fill('Approved')
    await button(page, 'Color #a78bfa').click()
    await dialog.getByRole('checkbox', { name: /Closes task/ }).check()
    await button(page, 'Save status').click()
    await button(page, 'Edit Approved').click()
    await expect(button(page, 'Color #a78bfa')).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByRole('checkbox', { name: /Closes task/ })).toBeChecked()
    await dialog.getByLabel('Status name').fill('Released')
    await button(page, 'Save status').click()
    const reordered = page.waitForResponse('**/api/default-statuses/reorder')
    await button(page, 'Move Released up').click()
    expect((await reordered).ok()).toBeTruthy()
    await page.reload()
    await expect(page).toHaveURL('/maintenance')
    await expect(button(page, 'Move Released down')).toBeEnabled()
  })

  await test.step('Create a project and a task in the new column', async () => {
    await button(page, 'New project').click()
    await dialog.getByLabel('Project name').fill('Product launch')
    await dialog.getByRole('button', { name: 'Create project' }).click()
    await button(page, 'Add task to Released').click()
    await dialog.getByLabel('Task title').fill('Publish release')
    await button(page, 'Create task').click()
    const lane = page.getByRole('region', { name: 'Released' })
    await expect(lane.getByRole('button', { name: 'Open Publish release' })).toBeVisible()
    await maintenance.click()
    await button(page, 'Delete Released').click()
    await dialog.getByRole('button', { name: 'Delete status' }).click()
    await expect(dialog).toBeHidden()
    await page.reload()
    await expect(button(page, 'Add status')).toBeVisible()
    await expect(button(page, 'Edit Released')).toHaveCount(0)
    const { projects } = await workspace(page)
    expect(projects.find((p) => p.key === 'OLD')?.statuses).toEqual((await existing.json()).statuses)
    expect(projects.find((p) => p.name === 'Product launch')?.statuses?.slice(-2)).toMatchObject([
      { name: 'Released', color: '#a78bfa', isClosed: true },
      { name: 'Done' },
    ])
  })

  await test.step('Hide a project and its tasks from a member', async () => {
    const member = await browser.newPage({ baseURL })
    try {
      const invite = await page.request.post('/api/invites', { headers })
      expect(invite.ok()).toBeTruthy()
      await register(member, 'Sam Reyes', (await invite.json()).token)
      await member.goto('/app')
      await button(member, 'Expand workspace navigation').click()
      await expect(member.getByRole('link', { name: 'Maintenance' })).toHaveCount(0)
      expect((await member.request.get('/api/maintenance')).status()).toBe(403)
      await expect(button(member, 'Product launch')).toBeVisible()
      expect((await workspace(member)).tasks).toMatchObject([{ title: 'Publish release' }])
      await page.reload()
      await page.setViewportSize({ width: 375, height: 720 })
      await expect(button(page, 'Add status')).toBeVisible()
      expect(await content.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false)
      await page.getByRole('tab', { name: /Manage spaces/ }).click()
      const space = page.getByRole('main').getByRole('button', { name: /Product launch/ })
      await space.click()
      await page.getByLabel('Search members').fill('Reyes')
      expect(await content.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false)
      await expect(page.getByRole('checkbox', { name: /Sam Reyes/ })).toBeChecked()
      await page.getByRole('checkbox', { name: 'All members' }).uncheck()
      await button(page, 'Save access').click()
      await expect(button(page, 'Save access')).toBeHidden()
      const snapshot = await workspace(member)
      expect(snapshot.projects).toMatchObject([{ key: 'OLD' }])
      expect(snapshot.tasks).toEqual([])
      expect((await workspace(page)).tasks).toMatchObject([{ title: 'Publish release' }])
      await expect(space).toContainText('Hidden')
      await space.click()
      await expect(page.getByRole('checkbox', { name: /Sam Reyes/ })).not.toBeChecked()
      await page.getByRole('checkbox', { name: 'All members' }).check()
      await button(page, 'Save access').click()
      await expect(space).toContainText('All members')
      expect((await workspace(member)).tasks).toMatchObject([{ title: 'Publish release' }])
    } finally {
      await member.close()
    }
  })

  await test.step('Older workspace bookmarks open on clean paths', async () => {
    await page.goto('/#attendance')
    await expect(page).toHaveURL('/attendance')
    await expect(page.getByRole('heading', { name: 'Attendance', exact: true })).toBeVisible()
    await page.goto('/#maintenance')
    await expect(page).toHaveURL('/maintenance')
    await expect(button(page, 'Add status')).toBeVisible()
  })
})
