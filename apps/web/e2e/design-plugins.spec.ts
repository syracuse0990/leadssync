import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const select = (page: Page, layer: string) => button(page, 'Select ' + layer).click()

async function plugin(page: Page, name: string, query?: string) {
  await button(page, 'Plugins').click()
  const catalog = page.getByRole('dialog', { name: 'Plugins', exact: true })
  if (query) await catalog.getByLabel('Search plugins').fill(query)
  await button(catalog, name).click()
  return page.getByRole('dialog', { name, exact: true })
}

async function commit(field: Locator, value: string) {
  await field.fill(value)
  await field.press('Enter')
}

async function reloadSaved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.reload()
  await expect(button(page, 'Plugins')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/demo/app/design')
  const dialog = page.getByRole('dialog')
  await button(page, 'New design project').click()
  await dialog.getByLabel('Project name').fill('Plugin tests')
  await button(dialog, 'Create project').click()
  await button(page, 'New file').click()
  await dialog.getByLabel('File name').fill('Training')
  await dialog.getByRole('radio', { name: 'Mobile app' }).click()
  await button(dialog, 'Create file').click()
  await expect(button(page, 'Plugins')).toBeVisible()
})

test('search for a vector icon and retain its size, tint and skew after reload', async ({ page }) => {
  const icons = await plugin(page, 'Icons', 'Iconify')
  await icons.getByLabel('Search icons').fill('rocket')
  await button(icons, 'rocket').click()
  await icons.getByRole('combobox', { name: 'Size' }).selectOption('48')
  await button(icons, 'Insert icon').click()
  await expect(button(page, 'Select Icon · rocket')).toHaveAttribute('aria-pressed', 'true')

  const overlay = await plugin(page, 'Color overlay')
  await commit(overlay.getByLabel('Overlay color hex'), '#7A48D6')
  await button(overlay, 'Apply overlay').click()
  const skew = await plugin(page, 'Skew')
  const horizontal = skew.getByRole('slider', { name: /Horizontal/ })
  await horizontal.press('ArrowRight')
  const degrees = await horizontal.inputValue()
  await button(skew, 'Apply skew').click()

  await reloadSaved(page)
  await select(page, 'Icon · rocket')
  await expect(page.getByLabel('W', { exact: true })).toHaveValue('48')
  await plugin(page, 'Color overlay')
  await expect(overlay.getByLabel('Overlay color hex')).toHaveValue('#7A48D6')
  await button(overlay, 'All plugins').click()
  await button(page, 'Skew').click()
  await expect(horizontal).toHaveValue(degrees)
})

test('reuse a preset as a file style and correct poor text contrast', async ({ page }) => {
  await select(page, 'Details button')
  const presets = await plugin(page, 'Style presets')
  await button(presets, 'Indigo').click()
  await button(presets, 'Apply style').click()
  const styler = await plugin(page, 'Styler')
  await styler.getByLabel('Style name').fill('Primary action')
  await button(styler, 'Save selection as style').click()
  await reloadSaved(page)
  await select(page, 'Back button')
  await plugin(page, 'Styler')
  await styler.getByRole('button', { name: /Primary action.*Apply/ }).click()
  const fill = page.getByLabel('Fill hex')
  await expect(fill).toHaveValue('5753D7')
  await button(page, 'Undo').click()
  await expect(fill).not.toHaveValue('5753D7')

  await select(page, 'Morning run')
  const contrast = await plugin(page, 'Contrast')
  await commit(contrast.getByLabel('Foreground hex'), '#EEEEEE')
  await commit(contrast.getByLabel('Background hex'), '#FFFFFF')
  await expect(contrast).toContainText(/Regular text · AA\s*Fail/)
  await contrast.getByRole('button', { name: /^Improve contrast/ }).click()
  await expect(contrast).toContainText(/Regular text · AA\s*Pass/)
  const improved = await contrast.getByLabel('Foreground hex').inputValue()
  await button(contrast, 'Apply foreground to layer').click()
  await expect(fill).toHaveValue(improved.slice(1))
})

test('Autoflow reconnects the two mobile screens when the target moves', async ({ page }) => {
  await select(page, 'Workout')
  const flow = await plugin(page, 'Autoflow')
  await button(flow, 'Reverse').click()
  await button(flow, 'Connect layers').click()
  const width = page.getByLabel('W', { exact: true })
  await expect(button(page, 'Select Flow arrow')).toHaveAttribute('aria-pressed', 'true')
  const length = Number(await width.inputValue())
  await reloadSaved(page)
  await select(page, 'Workout')
  const x = page.getByLabel('X', { exact: true })
  await commit(x, String(Number(await x.inputValue()) + 100))
  await select(page, 'Flow arrow')
  await expect(width).toHaveValue(String(length + 100))
})
