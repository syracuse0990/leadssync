import { test, expect } from '@playwright/test'
import type { Snapshot } from '../src/types'

test('paste media into a new task, retry an interrupted file, reopen and remove', async ({ page }) => {
  const headers = { 'X-LeadsSync': '1' }
  const post = async (route: string, data: object) =>
    page.request.post('/api/' + route, { headers, data })
  const snapshot = async (): Promise<Snapshot> => (await page.request.get('/api/workspace')).json()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const owner = await post('register', {
    name: 'Casey Reed',
    workspaceName: 'Design',
    email: crypto.randomUUID() + '@example.test',
    password: crypto.randomUUID(),
  })
  expect(owner.status()).toBe(204)
  expect(
    (await post('projects', { name: 'Campaign', key: 'CAM', color: '#5566aa', description: '' })).ok(),
  ).toBeTruthy()
  await page.goto('/app')
  await button('Add task to To do').click()
  await page.getByLabel('Task title').fill('Review media')
  const description = page.getByLabel('Description', { exact: true })
  await description.fill('Keep this text')
  await description.evaluate(async (el) => {
    const data = new DataTransfer()
    const image = await (await fetch('/people/0.webp')).blob()
    const video = await (await fetch('/leadssync-tour-mobile.mp4')).blob()
    data.items.add(new File([image], 'mockup.webp', { type: 'image/webp' }))
    data.items.add(new File([video], 'walkthrough.mp4', { type: 'video/mp4' }))
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  })
  await expect(description).toHaveValue('Keep this text')
  await expect(button('Preview mockup.webp')).toBeVisible()
  await description.evaluate((el) => {
    const data = new DataTransfer()
    data.items.add(new File(['copy'], 'copy notes.txt', { type: 'text/plain' }))
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }))
  })
  await page
    .getByLabel('Choose files')
    .setInputFiles({ name: 'outline.csv', buffer: Buffer.from('Title,Date'), mimeType: 'text/csv' })
  await expect(button('Remove outline.csv')).toBeVisible()
  await button('Remove outline.csv').click()
  await page.route(
    '**/attachments?name=walkthrough.mp4',
    (route) => route.fulfill({ status: 503, json: { error: 'Storage offline' } }),
    { times: 1 },
  )
  await button('Create task').click()
  await expect(page.getByRole('alert')).toContainText('Storage offline')
  expect((await snapshot()).tasks[0].attachments).toHaveLength(1)
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const saved = await snapshot()
  expect(saved.tasks).toHaveLength(1)
  expect(saved.tasks[0].attachments?.map((file) => file.name)).toEqual([
    'mockup.webp',
    'walkthrough.mp4',
    'copy notes.txt',
  ])
  await page.reload()
  await button('Open Review media').click()
  await button('Preview mockup.webp').click()
  await expect
    .poll(() =>
      page
        .getByRole('img', { name: 'mockup.webp' })
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)
  await button('Close preview').click()
  await button('Preview walkthrough.mp4').click()
  await expect
    .poll(() => page.locator('dialog video').evaluate((video: HTMLVideoElement) => video.duration))
    .toBeGreaterThan(1)
  await page.keyboard.press('Escape')
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download copy notes.txt' }).click()
  expect((await download).suggestedFilename()).toBe('copy notes.txt')
  await button('Remove mockup.webp').click()
  await button('Undo').click()
  await button('Remove copy notes.txt').click()
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await snapshot()).tasks[0].attachments?.map((file) => file.name)).toEqual([
    'mockup.webp',
    'walkthrough.mp4',
  ])
})

test('local demo stores a selected file in the browser and keeps a cancelled removal', async ({
  page,
}) => {
  await page.goto('/demo')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Open Homepage hero concepts').click()
  await page
    .getByLabel('Choose files')
    .setInputFiles({ name: 'references.txt', buffer: Buffer.from('refs'), mimeType: 'text/plain' })
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await button('Open Homepage hero concepts').click()
  await expect(page.getByRole('link', { name: 'Download references.txt' })).toBeVisible()
  await button('Remove references.txt').click()
  await button('Cancel').click()
  await button('Discard').click()
  await button('Open Homepage hero concepts').click()
  await expect(button('Remove references.txt')).toBeVisible()
})
