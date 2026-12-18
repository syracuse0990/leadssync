import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const canvas = (page: Page) => page.locator('canvas[aria-label="Design canvas"]')

async function draw(page: Page, shortcut: 'r' | 'o') {
  await page.bringToFront()
  const area = canvas(page)
  await area.focus()
  await page.keyboard.press(shortcut)
  const bounds = await area.boundingBox()
  if (!bounds) throw Error('Design canvas is not visible')
  const x = bounds.x + bounds.width * (shortcut === 'r' ? 0.2 : 0.6)
  const y = bounds.y + bounds.height * 0.4
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 96, y + 64, { steps: 5 })
  await page.mouse.up()
  await expect(button(page, shortcut === 'r' ? 'Select Rectangle 1' : 'Select Ellipse 1')).toBeVisible()
}

test('concurrent design edits merge across two tabs and retain private images on reload', async ({
  page,
  context,
}) => {
  const register = await page.request.post('/api/register', {
    headers: { 'X-LeadsSync': '1' },
    data: {
      name: 'Jordan Lee',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
      workspaceName: 'Design QA',
    },
  })
  expect(register.ok()).toBe(true)

  await page.goto('/app')
  await button(page, 'Expand workspace navigation').click()
  await page.getByRole('link', { name: 'Design', exact: true }).click()
  await expect(page).toHaveURL('/app/design')
  const modal = page.getByRole('dialog')
  await button(page, 'New design project').click()
  await modal.getByLabel('Project name').fill('Customer portal')
  await modal.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL(/\/app\/design\/projects\/[a-f0-9-]{36}$/)
  await button(page, 'New file').click()
  await modal.getByLabel('File name').fill('Dashboard')
  await expect(modal.getByRole('radio', { name: 'Blank canvas' })).toBeChecked()
  await button(page, 'Create file').click()
  await expect(page).toHaveURL(/\/app\/design\/files\/[a-f0-9-]{36}$/)
  await expect(canvas(page)).toBeVisible()

  const peer = await context.newPage()
  await peer.goto(page.url())
  await expect(canvas(peer)).toBeVisible()
  const endpoint = new URL(page.url()).pathname.replace('/app/', '/api/')
  const saved = (tab: Page, status = 200) =>
    tab.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === endpoint &&
        response.request().method() === 'PUT' &&
        response.status() === status,
    )

  // Pause one real write in transit. The peer must commit first so that the
  // stale client has to merge its local layer with the peer's Loro document.
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(endpoint, async (route) => {
    if (route.request().method() === 'PUT') await hold
    await route.continue()
  })
  try {
    const started = page.waitForRequest(
      (request) => request.method() === 'PUT' && new URL(request.url()).pathname === endpoint,
    )
    await draw(page, 'r')
    await started
    const otherSaved = saved(peer)
    await draw(peer, 'o')
    await otherSaved
    const conflict = saved(page, 409)
    const merged = saved(page)
    release()
    await conflict
    await merged
  } finally {
    release()
  }
  for (const tab of [page, peer]) {
    await tab.bringToFront()
    await expect(button(tab, 'Select Rectangle 1')).toBeVisible()
    await expect(button(tab, 'Select Ellipse 1')).toBeVisible()
    await expect(tab.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  }

  await page.bringToFront()
  const fixture = await page.request.get('/people/1.webp')
  expect(fixture.ok()).toBe(true)
  const imageSaved = saved(page)
  await page.locator('input[type="file"]').setInputFiles({
    name: 'avatar.webp',
    mimeType: 'image/webp',
    buffer: await fixture.body(),
  })
  await expect(button(page, 'Select avatar.webp')).toBeVisible()
  await imageSaved
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  const image = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      /^\/api\/design\/projects\/[a-f0-9-]+\/images\/[a-f0-9-]+$/.test(new URL(response.url()).pathname),
  )
  await page.reload()
  expect((await image).ok()).toBe(true)
  await expect(button(page, 'Select avatar.webp')).toBeVisible()
  await expect(button(page, 'Select Rectangle 1')).toBeVisible()
  await expect(button(page, 'Select Ellipse 1')).toBeVisible()
  await peer.close()
})
