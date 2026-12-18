import { expect, test } from '@playwright/test'

test('the demo can edit a starter, follow its prototype and export a PNG privately', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/api/')) writes.push(request.url())
  })
  await page.goto('/demo/app/design')
  await button('New design project').click()
  await modal.getByLabel('Project name').fill('Horizon')
  await button('Create project').click()
  await button('New file').click()
  await modal.getByLabel('File name').fill('Activity')
  await modal.getByRole('radio', { name: 'Mobile app' }).click()
  await button('Create file').click()
  await button('Present design').click()
  const preview = page.locator('canvas[aria-label="Interactive frame"]')
  await expect(preview).toBeVisible()
  const box = await preview.boundingBox()
  if (!box) throw Error('Missing presentation')
  // The starter links its bottom action to the Workout frame.
  const scale = Math.min(2, (box.width - 48) / 390, (box.height - 48) / 844)
  await preview.click({ position: { x: box.width / 2, y: box.height / 2 + (775 - 422) * scale } })
  await expect(modal.getByText('Workout', { exact: true })).toBeVisible()
  await button('Close preview').click()
  await button('Select Details button').click()
  const radius = page.getByLabel('Radius', { exact: true })
  await radius.fill('14')
  await radius.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.reload()
  await button('Select Details button').click()
  await expect(radius).toHaveValue('14')
  const download = page.waitForEvent('download')
  await button('Export PNG').click()
  expect((await download).suggestedFilename()).toBe('Details button.png')
  expect(writes).toEqual([])
})
