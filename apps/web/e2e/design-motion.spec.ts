import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('AI motion sends only the prompt and provider, and requires an explicit current-layer approval', async ({
  page,
}) => {
  const registration = await page.request.post('/api/register', {
    headers: { 'X-LeadsSync': '1' },
    data: {
      name: 'Motion Reviewer',
      workspaceName: 'Motion QA',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
    },
  })
  expect(registration.ok()).toBeTruthy()
  const calls: unknown[] = []
  await page.route('**/api/design/ai', (route) =>
    route.fulfill({ json: { openai: true, deepseek: true } }),
  )
  await page.route('**/api/design/files/*/motion', async (route) => {
    calls.push(route.request().postDataJSON())
    const first = { at: 0, x: 14, y: 0, scale: 95, angle: 0, opacity: 20, ease: 'linear' }
    await route.fulfill({ json: { keys: [first, { ...first, at: 1000, x: 0, opacity: 100 }] } })
  })
  const modal = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const click = (name: string) => button(name).click()
  await page.goto('/app/design')
  await click('New design project')
  await modal.getByLabel('Project name').fill('Animation')
  await modal.getByRole('button', { name: 'Create project' }).click()
  await click('New file')
  await modal.getByLabel('File name').fill('Activity flow')
  await modal.getByRole('radio', { name: 'Mobile app' }).click()
  await click('Create file')
  await click('Select Details button')
  await click('Plugins')
  await click('Motion')
  await click('Generate with AI')
  await expect(modal.getByText(/Only your prompt goes to DeepSeek Flash/)).toBeVisible()
  await expect(modal.getByLabel('Motion AI provider')).toHaveCount(0)
  const prompt = 'Ease in from the right.'
  await modal.getByLabel('Motion prompt').fill(prompt)
  expect(calls).toHaveLength(0)
  await click('Generate')
  await expect(button('Apply keyframes')).toBeVisible()
  expect(calls).toEqual([{ prompt, provider: 'deepseek' }])
  await expect(button('Export MP4')).toBeDisabled()
  // An unrelated change to the current track invalidates the previous AI suggestion.
  await click('Add keyframe')
  await expect(button('Apply keyframes')).toHaveCount(0)
  await expect(modal.getByRole('alert')).toContainText('changed')
  await click('Generate')
  await click('Apply keyframes')
  await click('Pause motion')
  await modal.getByLabel('Motion timeline').press('Home')
  await expect(modal.getByLabel('Offset X')).toHaveValue('14')
})

test('Motion exports a timed layer and keeps the translated prototype link clickable', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const click = (name: string) => button(name).click()
  const modal = page.getByRole('dialog')
  await page.goto('/demo/app/design')
  await click('New design project')
  await modal.getByLabel('Project name').fill('Prototype review')
  await click('Create project')
  await click('New file')
  await modal.getByLabel('File name').fill('Activity flow')
  await modal.getByRole('radio', { name: 'Mobile app' }).click()
  await click('Create file')
  await click('Select Details button')
  await click('Plugins')
  await click('Motion')
  await click('Slide up')
  await click('Pause motion')
  await modal.getByLabel('Motion timeline').press('End')
  const duration = modal.getByLabel('Duration (s)')
  await duration.fill('0.5')
  await duration.press('Enter')
  const offset = modal.getByLabel('Offset Y')
  await offset.fill('-300')
  await offset.press('Enter')
  await expect(offset).toHaveValue('-300')
  const supported = await page.evaluate(
    async () =>
      typeof VideoEncoder !== 'undefined' &&
      (
        await VideoEncoder.isConfigSupported({
          codec: 'avc1.42001f',
          width: 390,
          height: 844,
          bitrate: 1000000,
          framerate: 24,
        })
      ).supported,
  )
  for (const format of supported ? ['mp4', 'gif', 'svg'] : ['gif', 'svg']) {
    await modal.getByLabel('Motion format').selectOption(format)
    const downloading = page.waitForEvent('download')
    await click('Export ' + format.toUpperCase())
    const file = await downloading
    expect(file.suggestedFilename()).toBe('Activity.' + format)
    const data = await readFile(await file.path())
    if (format === 'mp4') expect(data.toString('ascii', 4, 8)).toBe('ftyp')
    if (format === 'gif') expect(data.toString('ascii', 0, 6)).toBe('GIF89a')
    if (format === 'svg') {
      expect(data.toString()).toContain('<animateTransform')
      expect(data.toString()).toContain('dur="500ms"')
    }
  }
  await click('Close plugins')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.reload()
  await click('Present design')
  await click('Replay motion')
  const preview = modal.locator('canvas[aria-label="Interactive frame"]')
  const box = await preview.boundingBox()
  if (!box) throw Error('Missing preview')
  const scale = Math.min(2, (box.width - 48) / 390, (box.height - 48) / 844)
  // The starter's mint button finishes 300 px above its initial position.
  const position = { x: box.width / 2, y: box.height / 2 + (476 - 422) * scale }
  await expect
    .poll(async () => {
      await preview.hover({ position })
      return preview.evaluate((c) => c.style.cursor)
    })
    .toBe('pointer')
  await preview.click({ position })
  await expect(modal.getByText('Workout', { exact: true })).toBeVisible()
  await click('Previous frame')
  await expect(button('Replay motion')).toBeVisible()
})
