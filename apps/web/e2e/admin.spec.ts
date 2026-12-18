import { expect, test } from '@playwright/test'

// Run once against a fresh, disposable local API with matching ADMIN_SETUP_HASH.
test('the Super Admin can suspend and restore one tenant while other tenants remain available', async ({
  page,
  browser,
  baseURL,
}) => {
  const token = process.env.TEST_SETUP_TOKEN
  test.skip(!token, 'Set TEST_SETUP_TOKEN when testing a fresh local database.')
  if (!baseURL || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseURL).hostname))
    throw Error('Local database required.')
  if (!token || !/^[a-f0-9]{64}$/.test(token))
    throw Error('TEST_SETUP_TOKEN must contain 64 lowercase hex characters.')

  const tenant = await browser.newPage({ baseURL })
  const other = await browser.newPage({ baseURL })
  const headers = { 'X-LeadsSync': '1' }
  const account = {
    name: 'Jordan Stone',
    email: crypto.randomUUID() + '@example.test',
    workspaceName: 'Solo ' + crypto.randomUUID().slice(0, 8),
    kind: 'individual',
    password: crypto.randomUUID(),
  }
  const setup = {
    name: 'Test administrator',
    email: crypto.randomUUID() + '@example.test',
    password: crypto.randomUUID(),
  }
  await test.step('Create isolated test customers and verify role boundaries', async () => {
    const registration = await tenant.request.post('/api/register', { headers, data: account })
    expect(registration.status()).toBe(204)
    const control = await other.request.post('/api/register', {
      headers,
      data: {
        ...account,
        email: crypto.randomUUID() + '@example.test',
        workspaceName: 'Control',
        kind: 'group',
      },
    })
    expect(control.status()).toBe(204)
    expect((await tenant.request.get('/api/admin/accounts')).status()).toBe(403)
    await tenant.goto('/')
    await expect(tenant.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  })

  await test.step('Create the Super Admin and check that setup cannot be replayed', async () => {
    await page.goto('/setup?token=' + token)
    await expect(page).toHaveURL('/setup')
    await page.getByLabel('Full name').fill(setup.name)
    await page.getByLabel('Email', { exact: true }).fill(setup.email)
    await page.getByLabel('Password', { exact: true }).fill(setup.password)
    await page.getByLabel('Confirm password', { exact: true }).fill(setup.password)
    await page.getByRole('button', { name: 'Create Super Admin' }).click()
    await expect(page.getByRole('heading', { name: 'Accounts', exact: true })).toBeVisible()
    const replay = await page.request.post('/api/admin/setup', {
      headers,
      data: { ...setup, token, email: crypto.randomUUID() + '@example.test' },
    })
    expect(replay.status()).toBe(403)
  })

  await test.step('Select one customer calendar and return to administration', async () => {
    await page.getByRole('link', { name: 'Attendance' }).click()
    const selector = page.getByRole('combobox', { name: 'Attendance workspace' })
    const { workspace } = await (await tenant.request.get('/api/workspace')).json()
    await selector.selectOption(workspace.id)
    await expect(page.getByText('Monthly schedule for ' + account.workspaceName)).toBeVisible()
    await page.getByRole('button', { name: 'Plot a shift', exact: true }).click()
    const member = page.getByRole('combobox', { name: 'Member', exact: true })
    await expect(member.locator('option:checked')).toHaveText(account.name)
    await page.getByRole('textbox', { name: 'Note' }).fill('Site review')
    await page.getByRole('button', { name: 'Plot shift', exact: true }).click()
    const event = page.getByRole('button', { name: /Jordan Stone .*Site review/ })
    await expect(event).toBeVisible()
    const second = await (await other.request.get('/api/workspace')).json()
    await selector.selectOption(second.workspace.id)
    await expect(page.getByText('Monthly schedule for Control')).toBeVisible()
    await expect(event).toHaveCount(0)
    await page.getByRole('link', { name: 'Accounts', exact: true }).click()
    await page.getByLabel(/^Search accounts/).fill(account.email)
    await page.getByLabel('Account type').selectOption('individual')
  })

  const row = page.getByRole('row').filter({ hasText: account.email })
  async function changeAccess(action: 'Suspend' | 'Reactivate') {
    await row.getByRole('button', { name: 'View ' + account.workspaceName }).click()
    const details = page.getByRole('dialog', { name: 'Account details' })
    await expect(details.getByText(account.email, { exact: true })).toBeVisible()
    const label = action + ' account'
    await details.getByRole('button', { name: label }).click()
    await page
      .getByRole('dialog', { name: label + '?' })
      .getByRole('button', { name: label })
      .click()
    await expect(
      row.getByText(action === 'Suspend' ? 'Suspended' : 'Active', { exact: true }),
    ).toBeVisible()
  }

  await test.step('Suspend one workspace, revoke its session and reject a new login', async () => {
    await changeAccess('Suspend')
    expect((await tenant.request.get('/api/workspace')).status()).toBe(401)
    expect((await other.request.get('/api/workspace')).status()).toBe(200)
    await tenant.reload()
    await tenant.getByRole('button', { name: 'Log in', exact: true }).first().click()
    await tenant.getByLabel('Email', { exact: true }).fill(account.email)
    await tenant.getByLabel('Password', { exact: true }).fill(account.password)
    await tenant.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(tenant.getByRole('alert')).toContainText(/suspended/i)
  })

  await test.step('Restore access with a fresh login and check the audit trail', async () => {
    await changeAccess('Reactivate')
    expect((await tenant.request.get('/api/workspace')).status()).toBe(401)
    await tenant.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(tenant.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    await page.getByRole('button', { name: 'Audit log' }).click()
    const events = page
      .getByRole('list', { name: 'Account changes' })
      .getByRole('listitem')
      .filter({ hasText: account.workspaceName })
    await expect(events).toHaveCount(2)
    await expect(events.first()).toContainText('reactivated')
    await expect(events.last()).toContainText('suspended')
  })

  await test.step('Inspect the read-only Team directory across accounts', async () => {
    await page.getByRole('link', { name: 'Team', exact: true }).click()
    await expect(page).toHaveURL('/users')
    const search = page.getByRole('searchbox', { name: 'Search team' })
    await search.fill(account.email)
    await expect(page.getByRole('main')).toContainText(account.email)
    await expect(page.getByRole('main')).toContainText(account.workspaceName)
    await expect(page.getByRole('button', { name: 'Invite members' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0)
    await page.goto('/app')
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Log in', exact: true }).first()).toBeVisible()
    expect((await page.request.get('/api/admin/accounts')).status()).toBe(401)
  })
  await tenant.close()
  await other.close()
})
