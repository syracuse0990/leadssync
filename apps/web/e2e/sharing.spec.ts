import { expect, test, type Page } from '@playwright/test'

const title = 'Review the homepage layout'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function createTask(page: Page) {
  const headers = { 'X-LeadsSync': '1' }
  const register = await page.request.post('/api/register', {
    headers,
    data: {
      name: 'Casey Reed',
      workspaceName: 'Design',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
    },
  })
  expect(register.ok()).toBeTruthy()
  const project = await page.request.post('/api/projects', {
    headers,
    data: { name: 'Campaign', key: 'CAM', color: '#5566aa', description: '' },
  })
  expect(project.ok()).toBeTruthy()
  await page.goto('/app')
  await button(page, 'Add task to To do').click()
  await page.getByLabel('Task title').fill(title)
  const description = page.getByRole('textbox', { name: 'Description', exact: true })
  await description.click()
  await description.pressSequentially('Check the hero section.')
  await description.evaluate(async (el) => {
    const data = new DataTransfer()
    const image = await (await fetch('/valley.webp')).blob()
    data.items.add(new File([image], 'sample.webp', { type: 'image/webp' }))
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  })
  await expect(description.locator('.te-image-block')).toBeVisible()
  await page.keyboard.type('Confirm on mobile.')
  await description
    .getByRole('textbox', { name: 'Concern', exact: true })
    .fill('The heading overlaps the image.')
  await description
    .getByRole('textbox', { name: 'Expected Output', exact: true })
    .fill('Allow room above the image.')
  await button(page, 'Create task').click()
  await button(page, 'Open ' + title).click()
  await page.getByLabel('Write a comment').fill('Use the smaller portrait.')
  await page.getByLabel('Choose comment images').setInputFiles('public/people/0.webp')
  await button(page, 'Post comment').click()
  await expect(button(page, 'Preview comment image 0.webp')).toBeVisible()
}

test('a public task is scoped, replaceable and revocable, including image URLs', async ({
  page,
  browser,
}) => {
  await createTask(page)
  await button(page, 'Share').click()
  const dialog = page.getByRole('dialog', { name: 'Share task publicly' })
  const duration = dialog.getByLabel('Link expires in')
  const files = dialog.getByLabel('Include attachments', { exact: true })
  const comments = dialog.getByLabel('Include comments', { exact: true })
  const url = dialog.getByLabel('Public link', { exact: true })
  await expect(duration).toHaveValue('168')
  await expect(files).not.toBeChecked()
  await expect(comments).not.toBeChecked()
  await duration.selectOption('1')
  await button(page, 'Create public link').click()
  const first = await url.inputValue()
  expect(first).toMatch(/\/s\/[0-9a-f]{64}$/)
  const visitor = await browser.newPage()
  const paths: string[] = []
  visitor.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/')) paths.push(path)
  })
  const heading = visitor.getByRole('heading', { name: title })
  const unavailable = visitor.getByRole('heading', { name: 'This link is no longer available' })
  try {
    await visitor.clock.install()
    await visitor.goto(first)
    await expect(heading).toBeVisible()
    await expect(visitor.getByText('Read-only')).toBeVisible()
    await expect(visitor.getByText('Check the hero section. Confirm on mobile.')).toBeVisible()
    await expect(visitor.locator('.pt-image, .pt-files, .pt-comments')).toHaveCount(0)
    await expect(visitor.getByText('The heading overlaps the image.')).toHaveCount(0)
    await visitor.clock.fastForward('01:00:02')
    await expect(unavailable).toBeVisible()
    await expect(heading).toHaveCount(0)

    await page.setViewportSize({ width: 375, height: 812 })
    await button(page, 'Replace link').click()
    await duration.selectOption('custom')
    await dialog.getByLabel('Days', { exact: true }).fill('3')
    await files.check()
    await comments.check()
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await button(page, 'Create replacement').click()
    const second = await url.inputValue()
    expect(second).not.toBe(first)
    await visitor.reload()
    await expect(unavailable).toBeVisible()
    await visitor.goto(second)
    await expect(heading).toBeVisible()
    await expect(visitor.getByText('The heading overlaps the image.')).toBeVisible()
    await expect(visitor.getByText('Allow room above the image.')).toBeVisible()
    await expect(visitor.getByText('Use the smaller portrait.')).toBeVisible()
    const image = visitor.locator('.pt-image img')
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
    const src = new URL((await image.getAttribute('src'))!, second).href
    await button(visitor, 'Preview sample.webp').click()
    await expect(visitor.getByRole('dialog', { name: 'Preview sample.webp' })).toBeVisible()
    await button(visitor, 'Close preview').click()
    await visitor.setViewportSize({ width: 390, height: 844 })
    expect(
      await visitor.locator('.public-task').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
    await button(visitor, 'Preview 0.webp').click()
    await expect(visitor.getByRole('dialog', { name: 'Preview 0.webp' })).toBeVisible()
    await button(visitor, 'Close preview').click()
    expect(paths.every((path) => path.startsWith('/api/shared/'))).toBe(true)
    await page.reload()
    await button(page, 'Share').click()
    await expect(dialog.getByText('Public link active')).toBeVisible()
    await expect(url).toHaveCount(0)
    await button(page, 'Revoke link').click()
    await button(page, 'Revoke access').click()
    await expect(button(page, 'Create public link')).toBeVisible()
    expect((await visitor.request.get(src)).status()).toBe(404)
    await visitor.evaluate(() => window.dispatchEvent(new Event('pageshow')))
    await expect(unavailable).toBeVisible()
    await expect(heading).toHaveCount(0)
  } finally {
    await visitor.close()
  }
})
