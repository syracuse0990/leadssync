import { test, expect, type Locator, type Page } from '@playwright/test'
import type { Snapshot } from '../src/types'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Description', exact: true })
const reviews = [
  { name: 'mockup.webp', concern: 'Heading is clipped', expectedOutput: 'Show the full heading' },
  { name: 'revised.webp', concern: 'Button is too small', expectedOutput: 'Increase the hit area' },
]
const block = (description: Locator, index: number) => description.locator('.te-image-block').nth(index)
const field = (row: Locator, name: string) => row.getByRole('textbox', { name, exact: true })

async function expectTaskClosed(page: Page, modulePath = '/demo/website-redesign/general/') {
  await expect(page.getByLabel('Task title', { exact: true })).toHaveCount(0)
  await expect(page).toHaveURL(modulePath)
}

function descriptionText(description: Locator) {
  return description.evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement
    copy.querySelectorAll('.te-image-block').forEach((row) => row.replaceWith('[image]'))
    return copy.textContent?.replace(/\u00a0/g, ' ')
  })
}

async function expectReview(row: Locator, review: (typeof reviews)[number]) {
  const image = row.locator(`img[alt="${review.name}"]`)
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await expect(field(row, 'Concern')).toHaveValue(review.concern)
  await expect(field(row, 'Expected Output')).toHaveValue(review.expectedOutput)
}

async function expectReviews(description: Locator) {
  await expect(description.locator('.te-image-block')).toHaveCount(2)
  expect(await descriptionText(description)).toBe('Keep this [image]updated [image]final text')
  for (const [index, review] of reviews.entries()) {
    await expectReview(block(description, index), review)
  }
}

async function pasteFiles(description: Locator, indexes: number[], video = false) {
  const files = indexes.map((index) => ({ index, name: reviews[index].name }))
  await description.evaluate(
    async (el, { files, video }) => {
      const data = new DataTransfer()
      for (const { index, name } of files) {
        const image = await (await fetch(`/people/${index}.webp`)).blob()
        data.items.add(new File([image], name, { type: 'image/webp' }))
      }
      if (video) {
        const clip = await (await fetch('/leadssync-tour-mobile.mp4')).blob()
        data.items.add(new File([clip], 'walkthrough.mp4', { type: 'video/mp4' }))
      }
      el.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      )
    },
    { files, video },
  )
}

async function pasteAtCaret(page: Page, includeVideo = false) {
  const description = editor(page)
  await expect(description).toHaveAttribute('contenteditable', 'true')
  await description.click()
  await description.pressSequentially('Keep this text')
  await description.press('Control+ArrowLeft')
  for (const index of reviews.keys()) {
    await pasteFiles(description, [index], includeVideo && index === 0)
    await expect(block(description, index)).toBeVisible()
    await expect(description).toBeFocused()
    await page.keyboard.type(index === 0 ? 'updated ' : 'final ')
  }
  for (const [index, review] of reviews.entries()) {
    const row = block(description, index)
    await field(row, 'Concern').fill(review.concern)
    await field(row, 'Expected Output').fill(review.expectedOutput)
  }
  await expectReviews(description)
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
  await expectTaskClosed(page, '/campaign/general/')
  const saved = await snapshot()
  expect(saved.tasks).toHaveLength(1)
  expect(saved.tasks[0].attachments?.map((file) => file.name)).toEqual([
    'mockup.webp',
    'walkthrough.mp4',
    'revised.webp',
    'copy notes.txt',
  ])
  const expectedImages = reviews.map(({ name, concern, expectedOutput }, i) => ({
    attachmentId: saved.tasks[0].attachments?.find((file) => file.name === name)?.id,
    offset: (i === 0 ? 'Keep this ' : 'Keep this updated ').length,
    concern,
    expectedOutput,
  }))
  expect(saved.tasks[0].descriptionImages).toEqual(expectedImages)
  await page.reload()
  await button('Open Review media').click()
  await expect(page).toHaveURL('/campaign/general/tasks/' + saved.tasks[0].id)
  await expectReviews(description)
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
  await expect(description.locator('.te-image-block')).toHaveCount(1)
  await expectReview(block(description, 0), reviews[1])
  await button('Undo').click()
  await expectReviews(description)
  await button('Remove copy notes.txt').click()
  await button('Save changes').click()
  await expectTaskClosed(page, '/campaign/general/')
  const updated = (await snapshot()).tasks[0]
  expect(updated.descriptionImages).toEqual(expectedImages)
  expect(updated.attachments?.map((file) => file.name)).toEqual([
    'mockup.webp',
    'walkthrough.mp4',
    'revised.webp',
  ])
})

test('demo preserves two-column image notes and removes them with their attachments', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const description = editor(page)
  const open = () => button('Open Homepage hero concepts').click()
  await page.goto('/demo')
  await open()
  await pasteAtCaret(page)
  await button('Save changes').click()
  await expectTaskClosed(page)
  await page.reload()
  await open()
  await expectReviews(description)
  const first = block(description, 0)
  const image = await first.locator('img[alt="mockup.webp"]').boundingBox()
  for (const label of ['Concern', 'Expected Output']) {
    const note = field(first, label)
    await expect(note).toHaveJSProperty('tagName', 'TEXTAREA')
    expect((await note.boundingBox())!.x).toBeGreaterThanOrEqual(image!.x + image!.width)
  }
  await button('Remove mockup.webp').click()
  await expect(description.locator('.te-image-block')).toHaveCount(1)
  await expectReview(first, reviews[1])
  expect(await descriptionText(description)).toBe('Keep this updated [image]final text')
  await button('Remove revised.webp').click()
  await expect(description.locator('.te-image-block')).toHaveCount(0)
  await button('Save changes').click()
  await expectTaskClosed(page)
  await page.reload()
  await open()
  await expect(description).toHaveText('Keep this updated final text')
  await expect(description.locator('.te-image-block')).toHaveCount(0)
  await expect(button('Remove mockup.webp')).toHaveCount(0)
  await expect(button('Remove revised.webp')).toHaveCount(0)
})

test('paste two images together and type before and after the pair', async ({ page }) => {
  await page.goto('/demo')
  const open = page.getByRole('button', { name: 'Open Homepage hero concepts' })
  const description = editor(page)
  const text = description.locator('.te-general-text')
  await open.click()
  await text.first().click()
  await pasteFiles(description, [0, 1])
  await expect(description.locator('.te-image-block')).toHaveCount(2)
  await text.first().click()
  await page.keyboard.type('Overview')
  await text.last().click()
  await page.keyboard.type('Conclusion')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expectTaskClosed(page)
  await expect(page.getByText('Overview Conclusion', { exact: true })).toBeVisible()
  await page.reload()
  await open.click()
  await expect(text.first()).toHaveText('Overview')
  await expect(text.last()).toHaveText('Conclusion')
  expect(await descriptionText(description)).toBe('Overview[image][image]Conclusion')
  for (const [index, { name }] of reviews.entries()) {
    await expect(block(description, index).locator(`img[alt="${name}"]`)).toBeVisible()
  }
})

test('narrow screens show notes below the preview and keep multiline edits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/demo')
  const open = page.getByRole('button', { name: 'Open Homepage hero concepts' })
  await open.click()
  const description = editor(page)
  await description.click()
  await pasteFiles(description, [0])
  const first = block(description, 0)
  const image = first.getByRole('button', { name: 'Enlarge mockup.webp' })
  const concern = field(first, 'Concern')
  const bounds = (await image.boundingBox())!
  expect((await concern.boundingBox())!.y).toBeGreaterThan(bounds.y + bounds.height)
  await image.click()
  await expect(page.getByRole('dialog', { name: 'Preview mockup.webp' })).toBeVisible()
  await page.getByRole('button', { name: 'Close preview' }).click()
  await concern.click()
  await page.keyboard.type('Menu')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Missing label')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expectTaskClosed(page)
  await page.reload()
  await open.click()
  await expect(concern).toHaveValue('Menu\nMissing label')
  await expect(field(first, 'Expected Output')).toHaveValue('')
  await concern.click()
  await pasteFiles(concern, [1])
  await expect(concern).toHaveValue('Menu\nMissing label')
  await expect(block(description, 1).locator('img[alt="revised.webp"]')).toBeVisible()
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
  await expectTaskClosed(page)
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
  await expectTaskClosed(page)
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
  await expectTaskClosed(page)
  await page.reload()
  await button('Open Homepage hero concepts').click()
  await expect(page.getByRole('link', { name: 'Download references.txt' })).toBeVisible()
  await button('Remove references.txt').click()
  await button('Cancel').click()
  await button('Discard').click()
  await button('Open Homepage hero concepts').click()
  await expect(button('Remove references.txt')).toBeVisible()
})
