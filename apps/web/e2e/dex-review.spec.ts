import { expect, test, type Page } from '@playwright/test'
import type { DexResult, DexState } from '../src/dex/types'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const privateNote = 'Private interview transcript'
const teamComment = 'Internal review in progress'
const reviewer = 'Alex Rivera'
const title = 'Sign-in and recovery'

async function prepare(page: Page) {
  async function post(path: string, data: object) {
    const res = await page.request.post('/api/' + path, { headers: { 'X-LeadsSync': '1' }, data })
    expect(res.ok(), path).toBe(true)
    return res
  }
  await post('register', {
    name: 'Casey Reed',
    email: crypto.randomUUID() + '@example.test',
    password: crypto.randomUUID(),
    workspaceName: 'Review studio',
  })
  const project = await (
    await post('projects', { name: 'Client portal', key: 'WEB', color: '#7761e7', description: '' })
  ).json()
  const module = await (
    await post('projects/' + project.id + '/modules', { name: 'Login', methodology: 'dex' })
  ).json()
  const endpoint = 'modules/' + module.id + '/dex'
  const state = async (): Promise<DexState> => (await page.request.get('/api/' + endpoint)).json()
  const invite: DexResult = await (
    await post(endpoint, {
      action: 'stakeholder',
      version: (await state()).version,
      kind: 'department',
      name: 'Operations',
      contact: 'ops@example.test',
      need: 'Faster sign-in',
    })
  ).json()
  await post(endpoint, {
    action: 'requirement',
    version: invite.state.version,
    stakeholderId: invite.state.stakeholders[0].id,
    title: 'Sign in',
    details: 'Support password reset',
    evidence: privateNote,
    fileIds: [],
  })
  await page.goto('/client-portal/login/')
  await button(page, 'UI & flow').click()
  return state
}

async function share(page: Page) {
  await button(page, 'Share for review').click()
  const dialog = page.getByRole('dialog', { name: 'Share for review' })
  await dialog.getByLabel('Link expires in').selectOption('24')
  await button(page, 'Create review link').click()
  const link = await dialog.getByLabel('Public review link').inputValue()
  expect(new URL(link).pathname).toMatch(/^\/s\/ui\/[0-9a-f]{64}$/)
  expect(new URL(link).origin).toBe(new URL(page.url()).origin)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  return link
}

test('Dex shares one UI revision, enforces requested changes and records an explicit sign-off', async ({
  page,
  browser,
}) => {
  const state = await prepare(page)
  await button(page, 'Create design').click()
  await page.getByLabel('Design title').fill(title)
  await page.getByLabel('Design notes').fill('Initial layout')
  await page.getByLabel('Process flow', { exact: true }).fill('Enter credentials and select Sign in.')
  await page.getByLabel('Design files').setInputFiles('public/valley.webp')
  await expect(button(page, 'Remove valley.webp')).toBeVisible()
  await button(page, 'Save design').click()
  await page.getByLabel('Team comment', { exact: true }).fill(teamComment)
  await button(page, 'Post comment').click()
  await expect(page.getByText(teamComment, { exact: true })).toBeVisible()
  const first = await share(page)

  const guest = await browser.newPage({ viewport: { width: 375, height: 812 } })
  const privateRequests: string[] = []
  guest.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/') && !path.startsWith('/api/shared/ui/')) privateRequests.push(path)
  })
  const unavailable = guest.getByRole('heading', { name: 'This review is no longer available' })
  try {
    await guest.goto(first)
    await expect(guest.getByRole('heading', { name: title })).toBeVisible()
    await expect(guest.getByText(teamComment)).toHaveCount(0)
    await expect(guest.getByText(privateNote)).toHaveCount(0)
    await expect(guest.getByText('ops@example.test')).toHaveCount(0)
    await button(guest, 'Preview valley.webp').click()
    const preview = guest.getByRole('dialog', { name: 'valley.webp' })
    await expect
      .poll(() => preview.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0)
    await preview.getByRole('button', { name: 'Close' }).click()
    await guest.getByLabel('Your full name').fill(reviewer)
    const text = guest.getByRole('textbox', { name: 'Feedback', exact: true })
    await text.fill('The logo looks good.')
    await button(guest, 'Post comment').click()
    await expect(guest.getByText('Comment posted.')).toBeVisible()
    await button(guest, 'Request changes').click()
    await text.fill('Move the reset link closer.')
    await button(guest, 'Send request').click()
    await expect(button(guest, 'Sign off')).toHaveCount(0)
    await expect(guest.getByText('Move the reset link closer.', { exact: true })).toBeVisible()
    expect((await state()).stage).toBe('review')

    await button(page, 'Refresh workflow').click()
    await expect(page.getByText('Move the reset link closer.', { exact: true })).toBeVisible()
    await button(page, 'New revision').click()
    await page.getByLabel('Design notes').fill('Reset link moved')
    await button(page, 'Save revision').click()
    await expect(page.getByText('Reset link moved', { exact: true })).toBeVisible()
    await guest.reload()
    await expect(unavailable).toBeVisible()
    const second = await share(page)
    expect(second).not.toBe(first)
    await guest.goto(second)
    await expect(guest.getByText('Reset link moved', { exact: true })).toBeVisible()
    await expect(guest.getByText('Move the reset link closer.', { exact: true })).toHaveCount(0)
    await guest.getByLabel('Your full name').fill(reviewer)
    await button(guest, 'Sign off').click()
    const confirm = button(guest, 'Confirm sign-off')
    await expect(confirm).toBeDisabled()
    await guest.getByRole('checkbox', { name: 'I approve this UI design and process flow.' }).check()
    await confirm.click()
    await expect(guest.getByText('Sign-off recorded')).toBeVisible()
    await guest.reload()
    await expect(guest.getByText('Sign-off recorded')).toBeVisible()
    await expect(button(guest, 'Post comment')).toHaveCount(0)
    expect(privateRequests).toEqual([])
    const result = await state()
    expect(result.stage).toBe('development')
    expect(result.designs.map((d) => d.feedback.map((item) => item.kind))).toEqual([
      ['comment', 'comment', 'changes'],
      ['approve'],
    ])
    await button(page, 'Refresh workflow').click()
    await expect(page.getByText(reviewer + ' approved the design and process flow.')).toBeVisible()
    await expect(page.getByText('Link for Operations · Self-reported name')).toBeVisible()
    await button(page, 'Manage link').click()
    await button(page, 'Revoke link').click()
    await button(page, 'Revoke link').click()
    await expect(page.getByRole('dialog', { name: 'Share for review' })).toBeHidden()
    await guest.reload()
    await expect(unavailable).toBeVisible()
    await button(page, 'Delivery').click()
    expect((await state()).stage).toBe('development')
    await expect(button(page, 'Send to QA')).toBeEnabled()
    await expect(page.getByText('Signed off by ' + reviewer)).toBeVisible()
  } finally {
    await guest.close()
  }
})
