import { text } from 'node:stream/consumers'
import { expect, test, type Page } from '@playwright/test'
import type { DexResult, DexState } from '../src/dex/types'
import type { Project } from '../src/types'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Module workflow' }).getByRole('button', { name, exact: true })

test('a partial timeline highlights early requests on mobile and can be cleared without losing priority', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/demo/website-redesign/general/')
  await button(page, 'Module settings').click()
  await button(page, 'Dex methodology').click()
  await button(page, 'Save changes').click()
  await nav(page, 'Requirements').click()
  const modal = page.getByRole('dialog')
  await button(page, 'Set timeline').click()
  await modal.getByLabel('Target release').fill('2029-03-10')
  await button(page, 'Save timeline').click()
  await button(page, 'Add stakeholder').click()
  await modal.getByLabel('Name', { exact: true }).fill('Finance')
  await button(page, 'Save stakeholder').click()
  for (const [title, priority, date] of [
    ['Download a receipt', 'low', '2029-03-10'],
    ['Email a receipt', 'high', '2029-03-03'],
  ]) {
    await button(page, 'Add requirement').click()
    await modal.getByLabel('Requirement title').fill(title)
    await modal.getByLabel('Priority').selectOption(priority)
    await modal.getByLabel('Needed by').fill(date)
    await button(page, 'Save requirement').click()
    await expect(modal).toHaveCount(0)
  }
  const requests = page.getByRole('region', { name: 'Requirement list' })
  const titles = requests.getByRole('heading', { level: 4 })
  await button(page, 'View request').click()
  await expect(titles).toHaveText(['Email a receipt'])
  await button(page, 'Show all').click()
  await page.getByLabel('Sort requirements').selectOption('priority')
  await expect(titles).toHaveText(['Email a receipt', 'Download a receipt'])
  await page.getByLabel('Search requirements').fill('Download')
  await expect(titles).toHaveText(['Download a receipt'])
  await button(page, 'Edit timeline').click()
  await button(page, 'Clear dates').click()
  await button(page, 'Save timeline').click()
  await expect(button(page, 'Set timeline')).toBeVisible()
  await page.reload()
  await nav(page, 'Requirements').click()
  await expect(button(page, 'Set timeline')).toBeVisible()
  await expect(requests.getByText('High priority')).toBeVisible()
  await expect(button(page, 'View request')).toHaveCount(0)
})

test('module settings, evidence, revision approval, QA loop, release records and journey stay in one module', async ({
  page,
}) => {
  const headers = { 'X-LeadsSync': '1' }
  const register = await page.request.post('/api/register', {
    headers,
    data: {
      name: 'Casey Reed',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
      workspaceName: 'Dex QA',
    },
  })
  expect(register.ok()).toBe(true)
  const project: Project = await (
    await page.request.post('/api/projects', {
      headers,
      data: { name: 'Sales portal', key: 'WEB', color: '#7761e7', description: '' },
    })
  ).json()
  const endpoint = '/api/modules/' + project.modules[0].id + '/dex'
  const state = async (): Promise<DexState> => (await page.request.get(endpoint)).json()
  const path = '/sales-portal/general/'
  await page.goto(path)
  await button(page, 'Summary').click()
  await expect(page.getByRole('region', { name: 'Module summary' })).toBeVisible()
  await button(page, 'Module settings').click()
  const modal = page.getByRole('dialog')
  await button(page, 'Dex methodology').click()
  await modal.getByLabel('Business analyst').selectOption({ label: 'Casey Reed' })
  await modal.getByLabel('Developer').selectOption({ label: 'Casey Reed' })
  await modal.getByLabel('QA lead').selectOption({ label: 'Casey Reed' })
  await button(page, 'Save changes').click()
  await nav(page, 'Delivery').click()
  await expect(page.getByText('Awaiting UI sign-off')).toBeVisible()
  await nav(page, 'Requirements').click()
  const timeline = {
    startDate: '2032-04-01',
    designDate: '2032-04-05',
    qaDate: '2032-04-12',
    targetDate: '2032-04-15',
  }
  const neededBy = '2032-04-19'
  await button(page, 'Set timeline').click()
  await expect(modal).toHaveAccessibleName('Expected timeline')
  await modal.getByLabel('Start date').fill(timeline.startDate)
  await modal.getByLabel('UI sign-off').fill(timeline.designDate)
  await modal.getByLabel('QA pass').fill('2032-04-03')
  await expect(modal.getByRole('alert')).toContainText('cannot be earlier')
  await expect(button(page, 'Save timeline')).toBeDisabled()
  await modal.getByLabel('QA pass').fill(timeline.qaDate)
  await modal.getByLabel('Target release').fill(timeline.targetDate)
  await button(page, 'Save timeline').click()
  await expect(button(page, 'Edit timeline')).toBeVisible()
  await button(page, 'Add stakeholder').click()
  await modal.getByRole('combobox', { name: 'Type' }).selectOption('department')
  await modal.getByLabel('Name', { exact: true }).fill('Accounting')
  await modal.getByLabel('Contact').fill('Private contact')
  await button(page, 'Save stakeholder').click()
  await button(page, 'Add requirement').click()
  await modal.getByLabel('Requirement title').fill('Email invoices')
  await modal.getByLabel('Priority').selectOption('high')
  await modal.getByLabel('Needed by').fill(neededBy)
  await modal.getByLabel('Details and acceptance criteria').fill('Receive a PDF after purchase.')
  await modal.getByLabel('Evidence notes').fill('Private interview notes')
  await modal.getByLabel('Evidence files').setInputFiles({
    name: 'interview.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Interview transcript'),
  })
  await expect(button(page, 'Remove interview.txt')).toBeVisible()
  await button(page, 'Save requirement').click()
  await expect(page.getByText('Private interview notes')).toBeVisible()
  const saved = await state()
  expect(saved.timeline).toEqual(timeline)
  expect(saved.requirements[0]).toMatchObject({ priority: 'high', neededBy })
  expect(saved.requirements[0].files[0].name).toBe('interview.txt')
  await nav(page, 'UI & flow').click()
  await button(page, 'Create design').click()
  await modal.getByLabel('Design title').fill('Customer invoice')
  await modal.getByLabel('Design notes').fill('One confirmation screen.')
  await modal.getByLabel('Process flow').fill('Checkout then confirm receipt.')
  await button(page, 'Save design').click()
  await expect(button(page, 'Share for review')).toBeVisible()
  const share = await page.request.post(endpoint, {
    headers,
    data: {
      version: (await state()).version,
      action: 'share',
      stakeholderId: saved.stakeholders[0].id,
      durationHours: 24,
    },
  })
  expect(share.ok()).toBe(true)
  const { token, state: review }: DexResult = await share.json()
  const pathForReview = '/api/shared/ui/' + token
  // Moving the release date must preserve the outstanding design approval request.
  await page.reload()
  await nav(page, 'Requirements').click()
  await button(page, 'Edit Email invoices').click()
  await button(page, 'Save requirement').click()
  await expect(modal).toHaveCount(0)
  expect((await state()).version).toEqual(review.version)
  await button(page, 'Edit timeline').click()
  await expect(modal.getByLabel('Target release')).toHaveValue(timeline.targetDate)
  const revised = { ...timeline, targetDate: '2032-04-16' }
  await modal.getByLabel('Target release').fill(revised.targetDate)
  await button(page, 'Save timeline').click()
  await expect(modal).toHaveCount(0)
  expect(await state()).toMatchObject({ timeline: revised, stage: 'review', review: review.review })
  const sharedDesign = await page.request.get(pathForReview)
  expect(sharedDesign.ok()).toBe(true)
  const publicText = await sharedDesign.text()
  for (const date of [...Object.values(revised), neededBy]) expect(publicText).not.toContain(date)
  const signoff = await page.request.post(pathForReview, {
    headers,
    data: { designId: review.designs[0].id, kind: 'approve', text: 'Accepted', author: 'Finance lead' },
  })
  expect(signoff.ok()).toBe(true)
  await page.reload()
  await nav(page, 'Delivery').click()
  async function step(label: string, note: string, release = false) {
    await button(page, label).click()
    await modal.getByRole('textbox').fill(note)
    if (release) await modal.getByRole('checkbox').check()
    await modal.getByRole('button', { name: label, exact: true }).click()
    await expect(modal).toHaveCount(0)
    await expect(page.getByText(note, { exact: true })).toBeVisible()
  }
  await step('Send to QA', 'First build')
  await step('Return to development', 'Fix email layout')
  await step('Send to QA', 'Fixed margins')
  await step('Pass QA', 'Verified PDF')
  await step('Record staging deployment', 'Staging build 2', true)
  await step('Return to development', 'Fix staging sender')
  await nav(page, 'Requirements').click()
  const qa = page.getByRole('listitem').filter({ hasText: 'QA pass' })
  await expect(qa).toBeVisible()
  await expect(qa).not.toContainText('Recorded')
  await nav(page, 'Delivery').click()
  await step('Send to QA', 'Corrected sender')
  await step('Pass QA', 'Retested PDF')
  await step('Record staging deployment', 'Staging build 3', true)
  await step('Record production deployment', 'Release 3', true)
  await nav(page, 'Requirements').click()
  await expect(qa).toContainText('Recorded')
  await expect(button(page, 'Edit timeline')).toHaveCount(0)
  await nav(page, 'User journey').click()
  await button(page, 'Write journey').click()
  await button(page, 'Start from approved flow').click()
  await expect(modal.getByRole('textbox')).toHaveValue(/Checkout then confirm receipt/)
  await modal.getByRole('textbox').fill('Pay, check the email, and open the invoice.')
  await button(page, 'Save journey').click()
  await button(page, 'Complete module').click()
  await expect(page.getByText('Module complete', { exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await button(page, 'Export documentation').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('general-journey.txt')
  const guide = await text(await file.createReadStream())
  for (const date of [...Object.values(revised), neededBy]) expect(guide).toContain(date)
  expect(guide).toMatch(/\bhigh\b/i)
  const done = await state()
  expect(done.stage).toBe('complete')
  expect(done.history.map((h) => h.action)).toEqual([
    'submit',
    'return',
    'submit',
    'pass',
    'stage',
    'return',
    'submit',
    'pass',
    'stage',
    'release',
    'finish',
  ])
  await button(page, 'Module settings').click()
  await button(page, 'Default methodology').click()
  await button(page, 'Save changes').click()
  await expect(button(page, 'Board')).toBeVisible()
  expect((await page.request.get(pathForReview)).status()).toBe(404)
  await button(page, 'Module settings').click()
  await button(page, 'Dex methodology').click()
  await button(page, 'Save changes').click()
  await nav(page, 'User journey').click()
  await expect(page.getByText(done.journey)).toBeVisible()
  expect((await page.request.get(pathForReview)).status()).toBe(404)
})
