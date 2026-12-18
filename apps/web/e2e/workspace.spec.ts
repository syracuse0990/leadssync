import { expect, test, type Locator } from '@playwright/test'

test('an owner can create a project and recover its tasks after signing back in', async ({
  page,
  context,
  baseURL,
}) => {
  const email = 'e2e-' + crypto.randomUUID() + '@example.test'
  const password = 'Test!' + crypto.randomUUID()
  const owner = 'Jordan Avery'
  const project = 'Product launch'
  const title = 'Review launch checklist'
  let taskUrl = ''
  const card = page.getByRole('button', { name: 'Open ' + title, exact: true })

  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort(),
  )

  // A functioning local demo alone should never make this integration test pass.
  async function submit(path: string, button: Locator) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) => res.request().method() === 'POST' && res.url() === baseURL + '/api/' + path,
      ),
      button.click(),
    ])
    expect(response.ok(), 'POST /api/' + path + ' returned ' + response.status()).toBe(true)
  }

  await test.step('Register a private workspace', async () => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Get started', exact: true }).first().click()
    await expect(page).toHaveURL('/signup')
    await page.getByLabel('Full name').fill(owner)
    await page.getByLabel('Email', { exact: true }).fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('radio', { name: 'Company' }).check()
    await page.getByLabel('Workspace name').fill('Launch Studio')
    await page.getByRole('button', { name: 'Back to account details' }).click()
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email)
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('radio', { name: 'Company' })).toBeChecked()
    await expect(page.getByLabel('Workspace name')).toHaveValue('Launch Studio')
    await submit('register', page.getByRole('button', { name: 'Create account' }))
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    const workspace = await page.request.get('/api/workspace')
    expect(await workspace.json()).toMatchObject({
      workspace: { name: 'Launch Studio', kind: 'company' },
      user: { role: 'owner' },
    })
  })

  await test.step('Create the first project and assign a task', async () => {
    await page.getByRole('button', { name: 'New project', exact: true }).first().click()
    const projectDialog = page.getByRole('dialog', { name: 'New project' })
    await projectDialog.getByLabel('Project name').fill(project)
    await projectDialog.getByLabel(/^Key/).fill('PRO')
    await submit('projects', projectDialog.getByRole('button', { name: 'Create project' }))
    await expect(projectDialog).toBeHidden()
    await expect(page).toHaveURL('/product-launch/general/')

    await page.getByRole('button', { name: 'Add task', exact: true }).first().click()
    const editor = page.getByRole('dialog', { name: 'New task' })
    await editor.getByLabel('Task title').fill(title)
    await editor.getByLabel('Assignee').selectOption({ label: owner })
    await editor.getByLabel('Priority').selectOption('high')
    await editor.getByLabel('New checklist item').fill('Check copy')
    await editor.getByRole('button', { name: 'landscape cover', exact: true }).click()
    await submit('tasks', editor.getByRole('button', { name: 'Create task' }))
    await expect(card).toBeVisible()
  })

  await test.step('Reload and verify saved fields', async () => {
    await page.reload()
    await card.click()
    const detail = page.getByRole('region', { name: 'Edit task PRO-1' })
    await expect(detail.getByLabel('Task title')).toHaveValue(title)
    await expect(page).toHaveURL(/\/product-launch\/general\/tasks\/[a-f0-9-]{36}$/)
    taskUrl = page.url()
    await expect(detail.getByRole('button', { name: 'landscape cover', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(detail.getByLabel('Assignee').locator('option:checked')).toHaveText(owner)
    await expect(detail.getByLabel('Priority')).toHaveValue('high')
    await expect(detail.getByLabel('Checklist item 1', { exact: true })).toHaveValue('Check copy')
    await detail.getByRole('button', { name: 'Back to project' }).click()
    await expect(page).toHaveURL('/product-launch/general/')
  })

  await test.step('Manage the workspace through Maintenance', async () => {
    await page.getByRole('button', { name: 'Expand workspace navigation' }).click()
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0)
    await page.getByRole('link', { name: 'Maintenance' }).click()
    const workspace = page.getByRole('tab', { name: /^Workspace/ })
    await workspace.click()
    const name = page.getByRole('textbox', { name: 'Workspace name' })
    await expect(name).toHaveValue('Launch Studio')
    await name.fill('Launch Office')
    const saved = page.waitForResponse(
      (r) => r.url() === baseURL + '/api/workspace' && r.request().method() === 'PATCH',
    )
    await page.getByRole('button', { name: 'Save changes', exact: true }).click()
    expect((await saved).ok()).toBeTruthy()
    await page.reload()
    await workspace.click()
    await expect(name).toHaveValue('Launch Office')
  })

  await test.step('Sign out, verify the private task disappears, then sign back in', async () => {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await expect(page.getByRole('button', { name: 'Workspace settings' })).toHaveCount(0)
    await submit('logout', page.getByRole('button', { name: 'Sign out', exact: true }))
    const logIn = page.getByRole('button', { name: 'Log in', exact: true }).first()
    await expect(logIn).toBeVisible()
    expect((await page.request.get('/api/workspace')).status()).toBe(401)
    await page.reload()
    await logIn.click()
    await expect(page).toHaveURL('/login')
    await expect(card).toHaveCount(0)
    await page.goto(taskUrl)
    await expect(page.getByLabel('Task title')).toHaveCount(0)
    await page.getByLabel('Email', { exact: true }).fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await submit('login', page.getByRole('button', { name: 'Sign in', exact: true }))
    await expect(page).toHaveURL(taskUrl)
    await expect(page.getByLabel('Task title')).toHaveValue(title)
    await page.getByRole('button', { name: 'Back to project' }).click()
    await expect(card).toBeVisible()
  })
})
