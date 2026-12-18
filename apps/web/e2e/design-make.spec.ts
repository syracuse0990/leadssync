import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (root: Locator | Page, name: string) => root.getByRole('button', { name, exact: true })

async function openMake(page: Page, mode: 'demo' | 'workspace' = 'demo') {
  await page.goto(mode === 'demo' ? '/demo/app/design' : '/app/design')
  const modal = page.getByRole('dialog')
  await button(page, 'New design project').click()
  await modal.getByLabel('Project name').fill('Studio')
  await button(modal, 'Create project').click()
  await button(page, 'New file').click()
  await modal.getByLabel('File name').fill('Studio sandbox')
  if (mode === 'workspace') await modal.getByRole('radio', { name: 'Mobile app' }).click()
  await button(modal, 'Create file').click()
  await button(page, 'Make').click()
  return page.getByRole('dialog', { name: 'Make' })
}

test('Make tracker keeps local records across device previews and resets them on demand', async ({
  page,
}) => {
  const make = await openMake(page)
  const app = make.getByRole('region', { name: 'Studio pipeline' })
  await button(app, 'New project').click()
  await app.getByLabel('Project name', { exact: true }).fill('Newsletter')
  await app.getByLabel('Stage', { exact: true }).selectOption('In progress')
  await button(app, 'Save record').click()
  const stage = app.getByLabel('Stage for Newsletter')
  await expect(stage).toHaveValue('In progress')
  await stage.selectOption('Ready')
  await button(make, 'Phone preview').click()
  await button(app, 'List').click()
  await app.getByLabel('Search records').fill('News')
  await expect(app.getByRole('article')).toHaveCount(1)
  await expect(stage).toHaveValue('Ready')
  await button(make, 'Desktop preview').click()
  await button(make, 'Reset app').click()
  await expect(stage).toHaveCount(0)
  await expect(app.getByRole('article')).toHaveCount(5)
})

test('Make form collects, edits and removes preview responses', async ({ page }) => {
  const make = await openMake(page)
  await button(make, 'Form').click()
  const app = make.getByRole('region', { name: 'Design feedback' })
  const feedback = app.getByLabel('What would you improve?', { exact: true })
  await app.getByLabel('How did the flow feel?', { exact: true }).selectOption('Mostly clear')
  await feedback.fill('Show progress')
  await button(app, 'Send feedback').click()
  await button(app, 'View responses').click()
  await expect(app.getByText('Show progress')).toBeVisible()
  await button(app, 'Edit Response 1').click()
  await feedback.fill('Show a step count')
  await button(app, 'Save changes').click()
  await expect(app.getByText('Show a step count')).toBeVisible()
  await button(app, 'Edit Response 1').click()
  await button(app, 'Delete').click()
  await button(app, 'Confirm delete').click()
  await expect(button(app, 'Responses (0)')).toBeVisible()
})

test('Make saves calculator settings and restores defaults instead of preview inputs after reload', async ({
  page,
}) => {
  const make = await openMake(page)
  await button(make, 'Calculator').click()
  const result = make.locator('output')
  await expect(result).toHaveText('2,889.00')
  await make.getByLabel('Hours', { exact: true }).fill('14')
  await expect(result).toHaveText('1,206.00')

  await button(make, 'Customize').click()
  await make.getByLabel('App title').fill('Studio quote')
  const hours = make.locator('details').filter({ hasText: 'Hours' })
  await hours.locator('summary').click()
  await hours.getByLabel('Field label').fill('Billable hours')
  await hours.getByLabel('Default · hours').fill('20')
  await make.getByLabel('Formula').fill('hours * unknown')
  await button(make, 'Apply changes').click()
  await expect(make.getByRole('alert')).toBeVisible()
  await make.getByLabel('Formula').fill('hours * rate + expenses')
  await button(make, 'Apply changes').click()
  await expect(result).toHaveText('1,850.00')
  await button(make, 'Undo app change').click()
  await expect(result).toHaveText('2,889.00')
  await button(make, 'Redo app change').click()
  await expect(result).toHaveText('1,850.00')

  await make.getByLabel('App title').fill('Final quote')
  await button(make, 'Save app').click()
  await expect(button(make, 'Saved')).toBeVisible()
  const quote = make.getByRole('region', { name: 'Final quote' })
  const input = quote.getByLabel('Billable hours', { exact: true })
  await input.fill('100')
  await expect(result).toHaveText('8,650.00')
  await button(make, 'Close Make').click()
  await page.reload()
  await button(page, 'Make').click()
  await expect(input).toHaveValue('20')
  await expect(result).toHaveText('1,850.00')
})

test('Make sends only the chosen frame, refines a draft and opens a working saved preview', async ({
  page,
  context,
}) => {
  const registration = await page.request.post('/api/register', {
    headers: { 'X-LeadsSync': '1' },
    data: {
      name: 'Alex',
      workspaceName: 'Design QA',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
    },
  })
  expect(registration.ok()).toBe(true)
  await page.route('**/api/design/ai', (route) =>
    route.fulfill({ json: { openai: true, deepseek: true } }),
  )
  const draft = {
    kind: 'calculator',
    title: 'Ticket calculator',
    subtitle: 'Price a group booking.',
    accent: '#166438',
    action: 'Save price',
    fields: [{ id: 'count', type: 'number', label: 'Tickets', required: true, options: [] }],
    records: [{ count: '2' }],
    formula: 'count * 12',
    resultLabel: 'Total',
  }
  const requests: unknown[] = []
  await page.route('**/api/design/files/*/make', (route) => {
    requests.push(route.request().postDataJSON())
    return route.fulfill({ json: requests.length === 1 ? draft : { ...draft, formula: 'count * 9' } })
  })
  const make = await openMake(page, 'workspace')
  const prompt = make.getByLabel('App prompt')
  const reference = make.getByLabel('Reference frame')
  const result = make.locator('output')
  const first = 'Use this layout to price tickets at $12 each.'
  await prompt.fill(first)
  await reference.selectOption({ index: 1 })
  await expect(make.getByLabel('Make AI provider')).toHaveCount(0)
  await expect(make.getByText(/screenshot of this frame to DeepSeek Flash/)).toBeVisible()
  expect(requests).toHaveLength(0)
  await button(make, 'Generate').click()
  await expect(result).toHaveText('24.00')
  expect(requests).toEqual([
    {
      provider: 'deepseek',
      prompt: first,
      image: expect.stringMatching(/^data:image\/jpeg;base64,\/9j\//),
    },
  ])
  await expect(reference).toHaveValue('')
  await expect(make.getByLabel('Refine the current app')).toBeChecked()
  await expect(make.getByText(/app definition and sample data to DeepSeek Flash/)).toBeVisible()
  const second = 'Change the price per ticket to $9.'
  await prompt.fill(second)
  await button(make, 'Generate').click()
  await expect(result).toHaveText('18.00')
  expect(requests).toHaveLength(2)
  expect(requests[1]).toEqual({ provider: 'deepseek', prompt: second, current: draft })

  await button(make, 'Save app').click()
  await button(make, 'Preview app').click()
  const link = await page.getByLabel('Preview link').inputValue()
  expect(new URL(link).origin).toBe(new URL(page.url()).origin)
  const preview = await context.newPage()
  await preview.setViewportSize({ width: 390, height: 844 })
  await preview.goto(link)
  const app = preview.getByRole('region', { name: 'Ticket calculator' })
  await expect(app.locator('output')).toHaveText('18.00')
  await app.getByLabel('Tickets', { exact: true }).fill('5')
  await expect(app.locator('output')).toHaveText('45.00')
  await expect(result).toHaveText('18.00')
})
