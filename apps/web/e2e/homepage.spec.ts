import { expect, test } from '@playwright/test'

test('the public site previews the product, identifies future features and opens the demo', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('All your work')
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
  await page.getByRole('button', { name: 'Explore demo' }).click()
  await expect(page).toHaveURL(/#demo$/)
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
