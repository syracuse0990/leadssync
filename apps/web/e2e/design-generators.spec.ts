import { expect, test, type Page } from '@playwright/test'

async function start(page: Page, demo = true) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  await page.goto(demo ? '/demo/app/design' : '/app/design')
  await button('New design project').click()
  await dialog.getByLabel('Project name').fill('Design generators')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await button('New file').click()
  await dialog.getByLabel('File name').fill('Private file name')
  await button('Create file').click()
  await expect(button('Plugins')).toBeVisible()
  return { button, dialog }
}

test('a wireframe and imported HTML remain editable without running embedded code or loading remote content', async ({
  page,
}) => {
  const { button, dialog } = await start(page)
  const external: string[] = []
  await page.route('https://unused.example/**', async (r) => {
    external.push(r.request().url())
    await r.abort()
  })
  await page.keyboard.press('Shift+p')
  await button('Wireframe Designer').click()
  await dialog.getByLabel('Heading').fill('Hello there')
  const preview = dialog.locator('canvas')
  await expect(preview).toBeVisible()
  expect(await preview.evaluate((el) => el.height / el.width)).toBeGreaterThan(2)
  await button('Insert wireframe').click()
  await expect(button('Select Email address')).toBeVisible()
  await button('Plugins').click()
  await button('HTML to Design').click()
  await dialog.getByLabel('HTML snippet')
    .fill(`<h2 style="background:url(https://unused.example/bg)">Hello HTML</h2>
  <img src="https://unused.example/photo" onerror="document.title='unexpected'">
  <script>document.title='unexpected'</script><iframe src="https://unused.example/embed"></iframe>`)
  await button('Preview HTML').click()
  await button('Insert layers').click()
  await expect(button('Select Hello HTML')).toBeVisible()
  expect(external).toEqual([])
  expect(await page.title()).not.toBe('unexpected')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.reload()
  await expect(button('Select Hello HTML')).toBeVisible()
  await expect(button('Select Email address')).toBeVisible()
})

test('AI Designer requires DeepSeek for wireframes and screenshot layouts and inserts only after review', async ({
  page,
}) => {
  expect(
    (
      await page.request.post('/api/register', {
        headers: { 'X-LeadsSync': '1' },
        data: {
          name: 'Alex',
          workspaceName: 'Design',
          email: crypto.randomUUID() + '@example.test',
          password: crypto.randomUUID(),
        },
      })
    ).ok(),
  ).toBe(true)
  let available = false
  await page.route('**/api/design/ai', (r) => r.fulfill({ json: { openai: true, deepseek: available } }))
  const requests: unknown[] = []
  await page.route('**/api/design/files/*/generate', (r) => {
    requests.push(r.request().postDataJSON())
    return r.fulfill({
      json: {
        name: 'AI draft',
        height: 844,
        background: '#ffffff',
        layers: [
          {
            kind: 'text',
            name: 'Greeting',
            x: 22,
            y: 75,
            w: 240,
            h: 56,
            size: 24,
            fill: '#235478',
            text: 'Welcome',
          },
        ],
      },
    })
  })
  const { button, dialog } = await start(page, false)
  await button('Plugins').click()
  await button('AI Designer').click()
  await dialog.getByLabel('Describe one screen').fill('A single sign-in screen')
  await expect(dialog.getByText(/DeepSeek Flash is unavailable/)).toBeVisible()
  await expect(button('Generate preview')).toBeDisabled()
  await expect(dialog.getByRole('combobox', { name: 'Provider' })).toHaveCount(0)
  await button('All plugins').click()
  available = true
  await button('AI Designer').click()
  await expect(dialog.getByText(/attached screenshot to DeepSeek Flash/)).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Output' }).selectOption('wireframe')
  await dialog.getByLabel('Describe one screen').fill('A single sign-in screen')
  await button('Generate preview').click()
  await expect(button('Insert design')).toBeEnabled()
  expect(requests.shift()).toEqual({
    provider: 'deepseek',
    mode: 'wireframe',
    width: 390,
    prompt: 'A single sign-in screen',
  })
  await dialog.getByRole('combobox', { name: 'Output' }).selectOption('design')
  await dialog.getByLabel('Describe one screen').fill('Simple profile screen')
  await dialog.locator('input[type=file]').setInputFiles('public/valley.webp')
  await expect(dialog.getByAltText('Reference screenshot')).toBeVisible()
  await expect(button('Insert design')).toBeDisabled()
  expect(requests).toEqual([])
  await button('Generate preview').click()
  await expect(button('Insert design')).toBeEnabled()
  expect(requests).toEqual([
    {
      provider: 'deepseek',
      mode: 'design',
      prompt: 'Simple profile screen',
      width: 390,
      image: expect.stringMatching(/^data:image\/jpeg;base64,/),
    },
  ])
  await button('Insert design').click()
  await expect(button('Select Greeting')).toBeVisible()
})
