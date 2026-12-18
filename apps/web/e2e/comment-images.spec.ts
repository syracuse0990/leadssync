import { expect, test, type Page } from '@playwright/test'
import type { Comment, Task } from '../src/types'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const composer = (page: Page) => page.getByRole('textbox', { name: 'Write a comment' })
const queue = (page: Page) => page.getByRole('group', { name: 'Images to post' })

async function paste(page: Page, names: string[]) {
  const input = composer(page)
  await input.focus()
  await input.evaluate(async (el, filenames) => {
    const data = new DataTransfer()
    const image = await (await fetch('/people/0.webp')).blob()
    for (const name of filenames) {
      data.items.add(new File([image], name, { type: 'image/webp' }))
    }
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  }, names)
}

async function preview(page: Page) {
  const name = 'Preview comment image design.webp'
  await button(page, name).click()
  const dialog = page.getByRole('dialog', { name })
  await expect
    .poll(() =>
      dialog
        .getByRole('img', { name: 'design.webp' })
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(composer(page)).toBeVisible()
}

test('comment images stay separate from task files and survive an upload retry', async ({ page }) => {
  const headers = { 'X-LeadsSync': '1' }
  const account = await page.request.post('/api/register', {
    headers,
    data: {
      name: 'Casey Reed',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
      workspaceName: 'Design',
    },
  })
  expect(account.ok()).toBeTruthy()
  const project = await page.request.post('/api/projects', {
    headers,
    data: { name: 'Campaign', key: 'CAM', color: '#5566aa', description: '' },
  })
  expect(project.ok()).toBeTruthy()
  await page.goto('/app')
  await button(page, 'Add task to To do').click()
  await page.getByLabel('Task title').fill('Review screenshots')
  const created = page.waitForResponse(
    (res) => res.url().endsWith('/api/tasks') && res.request().method() === 'POST',
  )
  await button(page, 'Create task').click()
  const task: Task = await (await created).json()
  await button(page, 'Open Review screenshots').click()
  await expect(page).toHaveURL('/campaign/general/tasks/' + task.id)

  const input = composer(page)
  await input.fill('Check the layout')
  await paste(page, ['design.webp', 'old.webp'])
  await expect(input).toHaveValue('Check the layout')
  await expect(page.getByRole('region', { name: 'Attachments' }).getByRole('listitem')).toHaveCount(0)
  await expect(
    page.getByRole('textbox', { name: 'Description', exact: true }).locator('img[alt="design.webp"]'),
  ).toHaveCount(0)
  await button(page, 'Remove comment image old.webp').click()
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(page, 'Add comment images').click(),
  ])
  await picker.setFiles('public/people/1.webp')
  await expect(queue(page).getByRole('img')).toHaveCount(2)
  await page.route(
    '**/comment-images',
    (route) => route.fulfill({ status: 503, json: { error: 'Storage offline' } }),
    { times: 1 },
  )
  await input.press('Control+Enter')
  await expect(page.getByRole('alert')).toContainText('Storage offline')
  await expect(input).toHaveValue('Check the layout')
  await expect(queue(page).getByRole('img')).toHaveCount(2)
  const posted = page.waitForResponse('**/comment-images')
  await button(page, 'Post comment').click()
  const comment: Comment = await (await posted).json()
  expect(comment.text).toBe('Check the layout')
  expect(comment.attachments?.map((file) => file.name)).toEqual(['design.webp', '1.webp'])
  await expect(queue(page)).toHaveCount(0)
  await expect(input).toHaveValue('')
  await page.reload()
  await expect(page.getByText('Check the layout', { exact: true })).toHaveCount(1)
  await preview(page)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download comment image design.webp' }).click()
  expect((await download).suggestedFilename()).toBe('design.webp')
})

test('demo supports image-only comments on mobile and deletes stored files with the task', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/demo/tasks/web-18')
  await expect(page).toHaveURL('/demo/website-redesign/general/tasks/web-18')
  const post = button(page, 'Post comment')
  await expect(post).toBeDisabled()
  await paste(
    page,
    Array.from({ length: 7 }, (_, i) => i + '.webp'),
  )
  await expect(page.getByRole('alert')).toContainText('up to 6 images')
  await expect(post).toBeDisabled()
  await paste(page, ['design.webp'])
  await preview(page)
  await post.click()
  await expect(queue(page)).toHaveCount(0)
  await expect(post).toBeDisabled()
  await page.reload()
  await preview(page)
  const discussion = page.getByRole('region', { name: 'Discussion' })
  expect(await discussion.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const countFiles = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open('leadssync-demo')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            const count = db.transaction('attachments').objectStore('attachments').count()
            count.onsuccess = () => resolve(count.result)
            count.onerror = () => reject(count.error)
            db.close()
          }
        }),
    )
  expect(await countFiles()).toBe(1)
  await button(page, 'Delete task').click()
  await page
    .getByRole('dialog', { name: 'Delete this task?' })
    .getByRole('button', { name: 'Delete task' })
    .click()
  await expect(page).toHaveURL('/demo/website-redesign/general/')
  await expect.poll(countFiles).toBe(0)
})
