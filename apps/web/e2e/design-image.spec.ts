import { expect, test, type Page } from '@playwright/test'

async function openGenerator(page: Page, openai = true) {
  const signup = await page.request.post('/api/register', {
    headers: { 'X-LeadsSync': '1' },
    data: {
      name: 'Ari',
      workspaceName: 'Image QA',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
    },
  })
  expect(signup.ok()).toBe(true)
  await page.route('**/api/design/ai', (r) => r.fulfill({ json: { openai, deepseek: true } }))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  await page.goto('/app/design')
  await button('New design project').click()
  await dialog.getByLabel('Project name').fill('Artwork')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await button('New file').click()
  await dialog.getByLabel('File name').fill('Unpublished landing page')
  await button('Create file').click()
  await button('Plugins').click()
  const ready = page.waitForResponse('**/api/design/ai')
  await button('Image generator').click()
  await ready
  return { button, dialog }
}

test('image generation sends only the requested options and uploads the reviewed PNG on insert', async ({
  page,
}) => {
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1536
    canvas.height = 1024
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#6545dc'
    ctx.fillRect(420, 320, 400, 400)
    return canvas.toDataURL('image/png')
  })
  const calls: unknown[] = []
  await page.route('**/api/design/files/*/images/generate', (route) => {
    const request = route.request()
    calls.push({ method: request.method(), body: request.postDataJSON() })
    return route.fulfill({ json: { image } })
  })
  const uploads: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && /^\/api\/design\/projects\/[^/]+\/images$/.test(path))
      uploads.push(path)
  })
  const { button, dialog } = await openGenerator(page)
  const prompt = 'A violet square with transparent margins'
  await dialog.getByLabel('Image prompt').fill(prompt)
  await dialog.getByLabel('Image size').selectOption('1536x1024')
  await dialog.getByLabel('Image quality').selectOption('low')
  await dialog.getByLabel('Transparent background').check()
  expect(calls).toEqual([])
  await button('Generate image').click()
  await expect(dialog.getByAltText('Generated preview')).toBeVisible()
  expect(calls).toEqual([
    { method: 'POST', body: { prompt, size: '1536x1024', quality: 'low', transparent: true } },
  ])
  expect(uploads).toEqual([])
  const endpoint = new URL(page.url()).pathname.replace('/app/', '/api/')
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === endpoint,
  )
  await dialog.getByRole('button', { name: 'Insert image', exact: true }).click()
  await expect(button('Select Generated image')).toBeVisible()
  expect(uploads).toHaveLength(1)
  expect((await saved).ok()).toBe(true)
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  const restored = page.waitForResponse(
    (r) => r.request().method() === 'GET' && new URL(r.url()).pathname.startsWith(uploads[0] + '/'),
  )
  await page.reload()
  const png = await restored
  expect(png.ok()).toBe(true)
  expect((await png.body()).toString('base64')).toBe(image.split(',')[1])
  await expect(button('Select Generated image')).toBeVisible()
  expect(calls).toHaveLength(1)
})

test('image generation stays unavailable when only DeepSeek is configured', async ({ page }) => {
  const { button, dialog } = await openGenerator(page, false)
  await expect(dialog).toContainText('OpenAI')
  const prompt = dialog.getByLabel('Image prompt')
  if (await prompt.isEditable()) await prompt.fill('A compass')
  await expect(button('Generate image')).toBeDisabled()
})

test('a rejected image request stays in the generator and never falls back to chat', async ({
  page,
}) => {
  const calls: string[] = []
  await page.route('**/api/design/files/**', async (route) => {
    const req = route.request()
    if (req.method() !== 'POST') return route.continue()
    calls.push(new URL(req.url()).pathname.split('/').slice(-2).join('/'))
    await route.fulfill({
      status: 429,
      json: { error: 'The provider reached its limit. Try again later.' },
    })
  })
  const { button, dialog } = await openGenerator(page)
  await button('App icon').click()
  await button('Generate image').click()
  await expect(dialog.getByRole('alert')).toContainText('provider reached its limit')
  await expect(dialog.getByRole('button', { name: 'Insert image' })).toBeDisabled()
  await expect(button('Generate image')).toBeEnabled()
  expect(calls).toEqual(['images/generate'])
})
