import { expect, test, type Page } from '@playwright/test'
import type { DexResult, DexState } from '../src/dex/types'
import type { Project } from '../src/types'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Module workflow' }).getByRole('button', { name, exact: true })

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
  await button(page, 'Add stakeholder').click()
  await modal.getByRole('combobox', { name: 'Type' }).selectOption('department')
  await modal.getByLabel('Name', { exact: true }).fill('Accounting')
  await modal.getByLabel('Contact').fill('Private contact')
  await button(page, 'Save stakeholder').click()
  await button(page, 'Add requirement').click()
  await modal.getByLabel('Requirement title').fill('Email invoices')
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
  await step('Record production deployment', 'Release 2', true)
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
  expect((await download).suggestedFilename()).toBe('general-journey.txt')
  const done = await state()
  expect(done.stage).toBe('complete')
  expect(done.history.map((h) => h.action)).toEqual([
    'submit',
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
