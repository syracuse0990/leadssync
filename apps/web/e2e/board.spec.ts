import { expect, test, type Page } from '@playwright/test'

test('Workspace groups Activity and Team on desktop and mobile', async ({ page }) => {
  await page.goto('/demo')
  const nav = page.getByRole('navigation', { name: 'Workspace' })
  const toggle = nav.getByTestId('workspace-navigation-toggle')
  const group = nav.getByRole('group', { name: 'Workspace navigation' })
  const activity = group.getByRole('button', { name: 'Activity' })
  const team = group.getByRole('link', { name: 'Team', exact: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(activity).toHaveCount(0)
  await expect(team).toHaveCount(0)
  await toggle.click()
  await activity.click()
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible()
  await expect(activity).toHaveAttribute('aria-current', 'page')
  await toggle.click()
  await expect(toggle).toHaveAccessibleName('Expand workspace navigation, current page: Activity')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await toggle.click()
  await team.click()
  await expect(nav).toBeHidden()
  await expect(page).toHaveURL('/demo/users')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Invite members' })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('rank cards, move across columns, persist and filter the shared board', async ({ page }) => {
  await page.goto('/demo')
  const source = page.getByRole('button', { name: 'Open Homepage hero concepts' })
  const done = page.getByRole('region', { name: 'Done' })
  const first = done.getByRole('button', { name: 'Open Project kickoff' })
  await source.dragTo(first, { targetPosition: { x: 10, y: 20 } })
  await expect(done.getByRole('button', { name: /^Open / }).first()).toHaveAccessibleName(
    'Open Homepage hero concepts',
  )
  await page.reload()
  await expect(done.getByRole('button', { name: /^Open / }).first()).toHaveAccessibleName(
    'Open Homepage hero concepts',
  )
  await page.getByRole('button', { name: 'Filter tasks' }).click()
  await page.getByRole('combobox', { name: 'Priority' }).selectOption('high')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(first).toHaveCount(0)
  await expect(source).toBeVisible()
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await expect(page.getByText('Homepage hero concepts', { exact: true })).toBeVisible()
  await expect(page.getByText('Project kickoff', { exact: true })).toHaveCount(0)
})

test('invite a new team member and share comments between accounts', async ({
  page,
  browser,
  baseURL,
}) => {
  const password = crypto.randomUUID()
  await page.goto('/')
  const session = await page.request.post('/api/register', {
    headers: { 'X-LeadsSync': '1' },
    data: {
      name: 'Owner',
      password,
      kind: 'group',
      email: crypto.randomUUID() + '@example.test',
      workspaceName: 'Invitations',
    },
  })
  expect(session.ok()).toBeTruthy()
  const project = await page.request.post('/api/projects', {
    headers: { 'X-LeadsSync': '1' },
    data: {
      name: 'Client handover',
      key: 'CLI',
      color: '#7761e7',
      description: '',
    },
  })
  expect(project.ok()).toBeTruthy()
  await page.reload()
  await page.getByRole('button', { name: 'Invite', exact: true }).click()
  await page.getByRole('button', { name: 'Create invite link' }).click()
  const link = await page.getByLabel('Private invitation link').inputValue()
  expect(link).toMatch(/^https?:\/\/[^/]+\/invite\?token=[a-f0-9]{64}$/)
  expect(new URL(link).origin).toBe(baseURL)
  await page.keyboard.press('Escape')
  const second = await browser.newPage({ baseURL })
  await second.goto(link)
  await expect(second).toHaveURL('/invite')
  await second.getByLabel('Full name').fill('New member')
  await second.getByLabel('Email', { exact: true }).fill(crypto.randomUUID() + '@example.test')
  await second.getByLabel('Password', { exact: true }).fill(password)
  await second.getByRole('button', { name: 'Join workspace' }).click()
  await expect(second.getByRole('heading', { name: 'Client handover' })).toBeVisible()
  await expect(second.getByRole('button', { name: 'Invite', exact: true })).toHaveCount(0)
  expect((await second.request.get('/api/members')).status()).toBe(403)
  expect((await second.request.get('/api/admin/accounts')).status()).toBe(403)
  await second.getByRole('button', { name: 'Add task', exact: true }).first().click()
  await second.getByLabel('Task title').fill('Prepare delivery')
  await second.getByRole('button', { name: 'Create task' }).click()
  await second.getByRole('button', { name: 'Open Prepare delivery' }).click()
  await second.getByLabel('Write a comment').fill('Ready to review')
  await second.getByRole('button', { name: 'Post comment' }).click()
  // The composer also contains this text while the request is in flight.
  const published = (tab: Page) => tab.getByRole('paragraph').filter({ hasText: 'Ready to review' })
  await expect(published(second)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Open Prepare delivery' }).click()
  await expect(published(page)).toBeVisible()
  await test.step('Only the account holder can suspend and restore a team member', async () => {
    await page.getByRole('button', { name: 'Back to project' }).click()
    await page.getByRole('button', { name: 'View team members' }).click()
    await expect(page).toHaveURL('/users')
    const actions = page.getByRole('button', { name: 'Actions for New member' })
    for (const action of ['Suspend member', 'Reactivate member']) {
      await actions.click()
      await page.getByRole('button', { name: action, exact: true }).click()
      const dialog = page.getByRole('dialog', { name: action + '?' })
      await dialog.getByRole('button', { name: action, exact: true }).click()
      await expect(dialog).toBeHidden()
      expect((await second.request.get('/api/workspace')).status()).toBe(401)
    }
    await actions.click()
    await expect(page.getByRole('button', { name: 'Suspend member', exact: true })).toBeVisible()
  })
  await second.close()
})
