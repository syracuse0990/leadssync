import { test, expect } from '@playwright/test'

test('private Mirror link follows selected screens and can pause, resume and disconnect', async ({
  page,
  browser,
}) => {
  const email = crypto.randomUUID() + '@example.test'
  const password = crypto.randomUUID()
  const signup = await page.request.post('/api/register', {
    headers: { 'X-LeadsSync': '1' },
    data: { name: 'Mirror reviewer', workspaceName: 'Mobile QA', email, password },
  })
  expect(signup.ok()).toBeTruthy()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/app/design')
  await button('New design project').click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Project name').fill('Mirror test')
  await modal.getByRole('button', { name: 'Create project' }).click()
  await button('New file').click()
  await modal.getByLabel('File name').fill('Activity review')
  await modal.getByRole('radio', { name: 'Mobile app' }).click()
  await button('Create file').click()
  await button('Select Details button').click()
  await button('Mirror on phone').click()
  await expect(modal.locator('.ds-share-code svg')).toBeVisible()
  const link = await modal.getByLabel('Preview link').inputValue()
  expect(link).toContain('preview=mirror')
  await page.keyboard.press('Escape')
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  try {
    await phone.goto(link)
    await expect(phone.locator('input[type=password]')).toBeVisible()
    await expect(phone.getByLabel('Interactive frame')).toHaveCount(0)
    await phone.locator('input[type=email]').fill(email)
    await phone.locator('input[type=password]').fill(password)
    await phone.locator('input[type=password]').press('Enter')
    const dialog = phone.getByRole('dialog', { name: 'Prototype preview' })
    const frame = dialog.locator('strong')
    const follow = dialog.getByRole('button', { name: 'Follow editor' })
    await expect(frame).toHaveText('Activity')
    await expect(dialog.getByLabel('Interactive frame')).toBeVisible()
    await expect(phone.getByRole('button', { name: 'Plugins' })).toHaveCount(0)
    await expect(follow).toHaveAttribute('aria-pressed', 'true')
    await button('Select Back button').click()
    await expect(frame).toHaveText('Workout')
    await follow.tap()
    await expect(follow).toHaveAttribute('aria-pressed', 'false')
    await button('Select Details button').click()
    await expect(frame).toHaveText('Workout')
    await follow.tap()
    await expect(frame).toHaveText('Activity')
    await button('Mirror on phone').click()
    await button('Stop broadcasting').click()
    await expect(follow).toHaveAttribute('title', 'Waiting for presenter')
  } finally {
    await phone.close()
  }
})
