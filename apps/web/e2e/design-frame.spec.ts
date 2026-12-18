import { expect, test, type Page } from '@playwright/test'

const analytics = 'Analytics • Desktop'

async function dashboard(page: Page, draft: object) {
  const signup = await page.request.post('/api/register', {
    headers: { 'X-LeadsSync': '1' },
    data: {
      name: 'Alex',
      workspaceName: 'Design QA',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
    },
  })
  expect(signup.ok()).toBe(true)
  await page.route('**/api/design/ai', (r) => r.fulfill({ json: { openai: true, deepseek: true } }))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  await page.goto('/app/design')
  await button('New design project').click()
  await modal.getByLabel('Project name').fill('Private workspace project')
  await modal.getByRole('button', { name: 'Create project' }).click()
  await button('New file').click()
  await modal.getByLabel('File name').fill('Private file name')
  await modal.getByRole('radio', { name: 'Dashboard' }).click()
  await button('Create file').click()
  await expect(button('Select ' + analytics)).toBeVisible()

  const file = new URL(page.url()).pathname.replace('/app/', '/api/')
  const calls: unknown[] = []
  await page.route(file + '/frame', (route) => {
    calls.push({ method: route.request().method(), body: route.request().postDataJSON() })
    return route.fulfill({ json: draft })
  })
  const toolbar = page.getByRole('toolbar', { name: 'Design tools' })
  const ai = toolbar.getByRole('button', { name: 'AI frame', exact: true })
  const dialog = page.getByRole('dialog', { name: 'AI frame', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Properties' })
  const start = inspector.getByRole('combobox', { name: 'Starting frame', exact: true })
  return { button, calls, ai, dialog, inspector, start }
}

test('prompting for Customers reuses the Analytics sidebar and links both screens after reload', async ({
  page,
}) => {
  const { button, calls, ai, dialog, inspector, start } = await dashboard(page, {
    name: 'Customers',
    background: '#f5f6fb',
    layers: [],
    sourceLabel: 'Customers',
    returnLabel: 'Overview',
    table: {
      title: 'Customers',
      subtitle: 'Manage people and accounts.',
      action: 'Add customer',
      columns: ['Customer', 'Email', 'Status'],
      rows: [
        ['Ana Reyes', 'ana@example.test', 'Active'],
        ['Sam Lee', 'sam@example.test', 'Pending'],
      ],
      accent: '#6459e9',
    },
  })
  const prompt =
    'Do the Customer Page, copy the Analytics Desktop Frame design, on content page just create a table for list of customers, make design modern on table'
  await ai.click()
  await dialog.getByLabel('Frame prompt').fill(prompt)
  await expect(dialog.getByLabel('Reference frame')).toHaveValue('auto')
  expect(calls).toEqual([])
  await dialog.getByRole('button', { name: 'Generate frame' }).click()
  const insert = dialog.getByRole('button', { name: 'Insert frame' })
  await expect(insert).toBeEnabled()
  expect(calls).toEqual([
    {
      method: 'POST',
      body: {
        provider: 'deepseek',
        prompt,
        width: 1200,
        height: 800,
        reference: {
          name: analytics,
          colors: expect.arrayContaining([expect.stringMatching(/^#6456df$/i)]),
          navigation: expect.arrayContaining(['Overview', 'Customers']),
          sidebar: 222,
          active: 'Overview',
          image: expect.stringMatching(/^data:image\/jpeg;base64,\/9j\//),
        },
      },
    },
  ])
  await expect(button('Select Ana Reyes')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Test prototype' }).click()
  const trial = page.getByRole('dialog', { name: 'Prototype preview' })
  await expect(trial.locator('strong')).toHaveText(analytics)
  await trial.getByRole('button', { name: 'Next frame' }).click()
  await expect(trial.locator('strong')).toHaveText('Customers')
  await trial.getByRole('button', { name: 'Close preview' }).click()
  await expect(button('Select Ana Reyes')).toHaveCount(0)
  await insert.click()
  await expect(button('Select Ana Reyes')).toBeVisible()
  await expect(page.locator('.ds-save')).toHaveText('Saved')
  await page.reload()
  await button('Select ' + analytics).click()
  await inspector.getByRole('button', { name: 'Prototype' }).click()
  await expect(start.getByRole('option', { name: 'Customers', exact: true })).toHaveCount(1)
  await button('Present design').click()

  const player = page.getByRole('dialog', { name: 'Prototype preview' })
  const title = player.locator('strong')
  const canvas = player.locator('canvas[aria-label="Interactive frame"]')
  await expect(title).toHaveText(analytics)
  const box = await canvas.boundingBox()
  if (!box) throw Error('No prototype viewport')
  // The player centers the 1200 × 800 starter with a 24 px inset on each side.
  const zoom = Math.min((box.width - 48) / 1200, (box.height - 48) / 800, 2)
  const sidebar = (y: number) =>
    canvas.click({
      position: { x: box.width / 2 + (95 - 600) * zoom, y: box.height / 2 + (y - 400) * zoom },
    })
  await sidebar(225) // Customers
  await expect(title).toHaveText('Customers')
  await sidebar(173) // Overview
  await expect(title).toHaveText(analytics)
  expect(calls).toHaveLength(1)
})

test('fills Frame 2 with six editable customer columns, round avatars and pagination', async ({
  page,
}) => {
  const columns = ['First Name', 'Last Name', 'Occupation', 'Platformed Used', 'Age', 'Action']
  const { button, calls, ai, dialog, inspector } = await dashboard(page, {
    name: 'Customers',
    background: '#f5f6fb',
    layers: [],
    sourceLabel: 'Customers',
    returnLabel: 'Overview',
    table: {
      title: 'Customers',
      subtitle: 'Manage customer profiles.',
      action: 'Add customer',
      columns,
      rows: [
        ['Ana', 'Reyes', 'Designer', 'Web', '29', 'View'],
        ['Sam', 'Lee', 'Developer', 'iOS', '32', 'View'],
        ['Jo', 'Chen', 'Analyst', 'Android', '38', 'View'],
        ['Pia', 'Santos', 'Manager', 'Web', '41', 'View'],
        ['Rae', 'King', 'Artist', 'iOS', '35', 'View'],
        ['Kim', 'Diaz', 'Engineer', 'Android', '28', 'View'],
        ['Max', 'Park', 'Writer', 'Web', '42', 'View'],
        ['Lou', 'Cruz', 'Teacher', 'iOS', '37', 'View'],
      ],
      accent: '#6459e9',
      pagination: true,
    },
  })
  await inspector.getByRole('button', { name: 'Insert Laptop frame' }).click()
  const field = (name: string) => inspector.getByLabel(name, { exact: true })
  for (const [name, value] of [
    ['Layer name', 'Frame 2'],
    ['W', '1207'],
    ['H', '756'],
  ]) {
    await field(name).fill(value)
    await field(name).press('Enter')
  }
  await expect(button('Select Frame 2')).toHaveAttribute('aria-pressed', 'true')
  await ai.click()
  const prompt =
    'Create a Customer page use same design on Analytics Desktop, the Main content will be a modern design table, with column names: First Name, Last Name, Occupation, Platformed Used, Age and Action. add a pagination, and add rounded avatar before the First name Column.'
  await dialog.getByLabel('Frame prompt').fill(prompt)
  const selected = (label: string) => dialog.getByLabel(label).locator('option:checked')
  await expect(selected('Destination')).toHaveText('Fill Frame 2')
  await expect(selected('Reference frame')).toContainText(analytics)
  await dialog.getByRole('button', { name: 'Generate frame' }).click()
  await expect(selected('Open from')).toHaveText('Customers')
  await expect(selected('Return from')).toHaveText('Overview')
  expect(calls).toMatchObject([
    {
      method: 'POST',
      body: { prompt, width: 1207, height: 756, reference: { name: analytics, sidebar: 222 } },
    },
  ])
  await dialog.getByRole('button', { name: 'Fill frame' }).click()
  await expect(field('Layer name')).toHaveValue('Customers')
  await expect(field('W')).toHaveValue('1207')
  await expect(field('H')).toHaveValue('756')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.reload()
  await expect(button('Select Previous')).toBeVisible()
  await expect(button('Select Current page')).toBeVisible()
  await expect(button('Select Next')).toBeVisible()
  await expect(button('Select Row action').first()).toBeVisible()
  await button('Select Avatar').first().click()
  await expect(inspector.getByRole('heading', { name: 'Ellipse' })).toBeVisible()
  await expect(field('H')).toHaveValue(await field('W').inputValue())
  for (const column of columns) {
    await button('Select ' + column).click()
    await expect(field('Text content')).toHaveValue(column)
    await expect(field('Text content')).toBeEditable()
  }
})

test('fresh design omits reference data and fills the selected empty frame in place', async ({
  page,
}) => {
  const { button, calls, ai, dialog, inspector, start } = await dashboard(page, {
    name: 'Welcome',
    background: '#f5efe8',
    layers: [
      {
        kind: 'text',
        name: 'Welcome message',
        text: 'Hello again',
        x: 40,
        y: 40,
        w: 330,
        h: 58,
        size: 30,
        fill: '#612a23',
      },
    ],
  })
  await inspector.getByRole('button', { name: 'Insert Laptop frame' }).click()
  await expect(button('Select Laptop 2')).toHaveAttribute('aria-pressed', 'true')
  const prototype = inspector.getByRole('button', { name: 'Prototype' })
  await prototype.click()
  const original = await start
    .getByRole('option', { name: 'Laptop 2', exact: true })
    .getAttribute('value')
  if (!original) throw Error('Missing destination frame ID')
  await inspector.getByRole('button', { name: 'Design', exact: true }).click()
  await ai.click()
  const prompt = 'Create a minimal welcome screen with a new visual identity'
  await dialog.getByLabel('Reference frame').selectOption('none')
  await dialog.getByLabel('Frame prompt').fill(prompt)
  await dialog.getByRole('button', { name: 'Generate frame' }).click()
  const fill = dialog.getByRole('button', { name: 'Fill frame' })
  await expect(fill).toBeEnabled()
  expect(calls).toEqual([
    { method: 'POST', body: { provider: 'deepseek', prompt, width: 1280, height: 800 } },
  ])
  await fill.click()
  await expect(button('Select Welcome message')).toBeVisible()
  await expect(page.locator('.ds-save')).toHaveText('Saved')
  await page.reload()
  await button('Select Welcome message').click()
  await prototype.click()
  // The first option is "Selection or first frame", followed by the two original frame IDs.
  await expect(start.locator('option')).toHaveCount(3)
  await expect(start.locator('option[value="' + original + '"]')).toHaveCount(1)
  await expect(start.getByRole('option', { name: analytics, exact: true })).toHaveCount(1)
  await button('Present design').click()
  const player = page.getByRole('dialog', { name: 'Prototype preview' })
  await expect(player.getByLabel('Jump to frame')).toHaveValue(original)
})
