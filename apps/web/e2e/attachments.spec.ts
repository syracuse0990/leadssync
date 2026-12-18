import { test, expect, type Locator, type Page } from '@playwright/test'
import type { Snapshot } from '../src/types'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Description', exact: true })
const inlineImage = (description: Locator) => description.locator('img[alt="mockup.webp"]')

async function expectInlineImage(description: Locator) {
  const image = inlineImage(description)
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  // Include the image position in the assertion without depending on editor wrappers.
  const content = await description.evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement
    copy.querySelector('img[alt="mockup.webp"]')!.replaceWith('[image]')
    return copy.textContent?.replace(/\u00a0/g, ' ')
  })
  expect(content).toBe('Keep this [image]updated text')
}

async function pasteAtCaret(page: Page, includeVideo = false) {
  const description = editor(page)
  await expect(description).toHaveAttribute('contenteditable', 'true')
  await description.click()
  await description.pressSequentially('Keep this text')
  await description.press('Control+ArrowLeft')
  await description.evaluate(async (el, video) => {
    const data = new DataTransfer()
    const image = await (await fetch('/people/0.webp')).blob()
    data.items.add(new File([image], 'mockup.webp', { type: 'image/webp' }))
    if (video) {
      const clip = await (await fetch('/leadssync-tour-mobile.mp4')).blob()
      data.items.add(new File([clip], 'walkthrough.mp4', { type: 'video/mp4' }))
    }
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  }, includeVideo)
  await expect(description).toHaveText('Keep this text')
  await expect(inlineImage(description)).toBeVisible()
  await expect(description).toBeFocused()
  await page.keyboard.type('updated ')
  await expectInlineImage(description)
}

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
  const description = editor(page)
  await pasteAtCaret(page, true)
  await expect(description.locator('video')).toHaveCount(0)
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
  await expectInlineImage(description)
  await button('Preview mockup.webp').click()
  await expect
    .poll(() =>
      page
        .getByRole('dialog', { name: 'Preview mockup.webp' })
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
  await expect(inlineImage(description)).toHaveCount(0)
  await button('Undo').click()
  await expectInlineImage(description)
  await button('Remove copy notes.txt').click()
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await snapshot()).tasks[0].attachments?.map((file) => file.name)).toEqual([
    'mockup.webp',
    'walkthrough.mp4',
  ])
})

test('demo preserves inline images and removes them with their attachments', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const description = editor(page)
  const open = () => button('Open Homepage hero concepts').click()
  await page.goto('/demo')
  await open()
  await pasteAtCaret(page)
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await open()
  await expectInlineImage(description)
  await button('Remove mockup.webp').click()
  await expect(inlineImage(description)).toHaveCount(0)
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await open()
  await expect(description).toHaveText('Keep this updated text')
  await expect(inlineImage(description)).toHaveCount(0)
  await expect(button('Remove mockup.webp')).toHaveCount(0)
})

test('plain descriptions open as text and pasted HTML cannot insert unsafe elements', async ({
  page,
}) => {
  await page.goto('/demo')
  const open = page.getByRole('button', { name: 'Open Write product page copy' })
  const description = editor(page)
  const original = 'Draft headlines and descriptions for the new feature pages.'
  await open.click()
  await expect(description).toHaveText(original)
  await description.click()
  await description.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'Pasted notes')
    data.setData(
      'text/html',
      '<p onclick="return false">Pasted notes<img src="/people/0.webp" alt="untrusted"></p>',
    )
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  })
  await expect(description).toContainText('Pasted notes')
  await expect(description.locator('[onclick], img[alt="untrusted"]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Discard changes?' })).toBeVisible()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await open.click()
  await expect(description).toHaveText(original)
  await description.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('insert image supports undo, redo, removal before upload and keyboard save', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const description = editor(page)
  await page.goto('/demo')
  await button('Add task to To do').click()
  await page.getByLabel('Task title').fill('Undo image')
  await description.click()
  await page.keyboard.type('Before')
  await description.press('Enter')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Insert image').click()])
  await chooser.setFiles('public/people/0.webp')
  const image = description.locator('img[alt="0.webp"]')
  await expect(image).toBeVisible()
  await description.press('Control+z')
  await expect(image).toHaveCount(0)
  await expect(button('Remove 0.webp')).toHaveCount(0)
  await expect(description).toHaveText('Before')
  await description.press('Control+y')
  await expect(image).toBeVisible()
  await expect(button('Remove 0.webp')).toBeVisible()
  await description.press('Backspace')
  await expect(image).toHaveCount(0)
  await page.keyboard.type('After')
  await description.press('Control+Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await button('Open Undo image').click()
  expect(await description.textContent()).toBe('Before\nAfter')
  await expect(button('Remove 0.webp')).toHaveCount(0)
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
