import { expect, test } from '@playwright/test'

test('the public site previews the product, identifies future features and opens the demo', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('All your work')
  await page.getByRole('button', { name: 'Try project views' }).click()
  await page.getByRole('button', { name: 'Preview List' }).click()
  await expect(page.getByRole('button', { name: 'Preview List' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: 'Product', exact: true }).first().click()
  await page.getByRole('button', { name: 'Planned integrations' }).click()
  await expect(page.getByText('Planned', { exact: true })).toBeVisible()
  await expect(page.getByText(/Planned opt-in connections/)).toBeVisible()
  await page.getByRole('button', { name: 'AI assistance & workflows' }).click()
  await expect(
    page.getByRole('heading', { name: 'Turn a brief into a plan you can edit.' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Watch preview' }).click()
  await expect(page.getByRole('button', { name: 'Jump to AI assistance & workflows' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.locator('video')).toBeInViewport()
  await page.getByRole('button', { name: 'Explore demo' }).click()
  await expect(page).toHaveURL('/demo/website-redesign/general/')
  await expect(page.getByRole('heading', { name: 'Website Redesign', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'LeadsSync', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('All your work')
})

test('mobile navigation reaches the individual, group and company options', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: 'Solutions' }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Companies' }).click()
  await expect(page.getByText('Portfolio overview')).toBeVisible()
  await page.getByRole('button', { name: 'Individuals' }).click()
  await expect(page.getByText('Personal workspace')).toBeVisible()
  await page.getByRole('button', { name: 'Groups' }).click()
  await expect(page.getByText('Design team', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Create your workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
})

test('the silent tour plays, seeks to all seven chapters, pauses and loops', async ({ page }) => {
  await page.goto('/')
  const video = page.locator('video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
  await expect(video).toHaveJSProperty('muted', true)
  await expect(video).toHaveJSProperty('playsInline', true)
  await expect(video).toHaveJSProperty('duration', 38.5)
  await page.getByRole('button', { name: 'Full screen', exact: true }).click()
  await page.getByRole('button', { name: 'Exit full screen' }).click()
  await page.getByRole('button', { name: 'Pause tour' }).click()
  await expect(video).toHaveJSProperty('paused', true)
  const labels = [
    'Project board',
    'Collaborative design',
    'Online meetings',
    'Attendance calendars',
    'Connected apps',
    'AI assistance & workflows',
    'User journeys',
  ]
  for (const [i, label] of labels.entries()) {
    const button = page.getByRole('button', { name: 'Jump to ' + label })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => !v.seeking && Math.floor(v.currentTime / 5.5)))
      .toBe(i)
  }
  await page.getByRole('button', { name: 'Play tour' }).click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(5.5)
  await page.getByRole('navigation').getByRole('button', { name: 'Roadmap', exact: true }).click()
  await expect(video).not.toBeInViewport()
  await expect(video).toHaveJSProperty('paused', true)
  await page.getByRole('button', { name: 'LeadsSync home' }).click()
  await expect(video).toHaveJSProperty('paused', false)
})

test('reduced motion keeps a still until manual play on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const video = page.locator('video')
  await expect(video).toHaveJSProperty('videoWidth', 1008)
  await expect(video).toHaveJSProperty('paused', true)
  await page.getByLabel('Tour chapter', { exact: true }).selectOption({ label: 'Online meetings' })
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(11)
  await expect(video).toHaveJSProperty('paused', true)
  await page.getByRole('button', { name: 'Play tour' }).click()
  await expect(video).toHaveJSProperty('paused', false)
})

test('the original board remains available if video playback fails', async ({ page }) => {
  await page.route('**/leadssync-tour.mp4', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByText(/Video unavailable/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Preview Board' })).toBeVisible()
})
