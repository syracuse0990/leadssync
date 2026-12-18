import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const headers = { 'X-LeadsSync': '1' }

test('a member who requires approval can sign in only after the Account Holder approves', async ({
  page,
  browser,
  baseURL,
}) => {
  const registration = await page.request.post('/api/register', {
    headers,
    data: {
      name: 'Morgan Lee',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
      workspaceName: 'North Studio',
    },
  })
  expect(registration.status()).toBe(204)
  const member = await browser.newPage({ baseURL })
  const email = crypto.randomUUID() + '@example.test'
  const password = crypto.randomUUID()
  const main = page.getByRole('main')
  try {
    await test.step('Create a private invitation with approval required', async () => {
      await page.goto('/team')
      await expect(page).toHaveURL('/users')
      await button(page, 'Invite members').click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel('Email address').fill(email)
      await dialog.getByRole('checkbox', { name: /Require approval/ }).check()
      await button(page, 'Create invite link').click()
      const link = await dialog.getByLabel('Private invitation link').inputValue()
      expect(new URL(link).origin).toBe(baseURL)
      await page.keyboard.press('Escape')
      await page.getByRole('tab', { name: /^Invites/ }).click()
      await expect(main).toContainText(email)
      await member.goto(link)
      await member.getByLabel('Full name').fill('Alex Cruz')
      await member.getByLabel('Email', { exact: true }).fill(email)
      await member.getByLabel('Password', { exact: true }).fill(password)
      await button(member, 'Join workspace').click()
      await expect(member.getByRole('heading', { name: 'Awaiting approval' })).toBeVisible()
      const login = await member.request.post('/api/login', { headers, data: { email, password } })
      expect(login.status()).toBe(401)
      expect((await member.request.get('/api/workspace')).status()).toBe(401)
    })

    await test.step('Review a pending request on mobile and approve it', async () => {
      await page.setViewportSize({ width: 375, height: 812 })
      await page.reload()
      await page.getByRole('tab', { name: /^Pending/ }).click()
      await expect(main).toContainText(email)
      expect(await main.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false)
      await button(page, 'Approve Alex Cruz').click()
      await page.getByRole('dialog').getByRole('button', { name: 'Approve request' }).click()
      await expect(page.getByRole('dialog')).toBeHidden()
      await page.getByRole('tab', { name: /^Active/ }).click()
      await expect(main).toContainText(email)
    })

    await test.step('Filter and edit the active member', async () => {
      const search = page.getByRole('searchbox', { name: 'Search team' })
      const actions = button(page, 'Actions for Alex Cruz')
      await expect(actions).toBeVisible()
      await search.fill('unmatched')
      await expect(actions).toHaveCount(0)
      await search.fill(email)
      await actions.click()
      await button(page, 'Edit member').click()
      const dialog = page.getByRole('dialog', { name: 'Edit member' })
      await dialog.getByLabel('Full name').fill('Alex Reyes')
      await button(page, 'Save changes').click()
      await expect(button(page, 'Actions for Alex Reyes')).toBeVisible()
      expect(await main.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false)
    })

    await test.step('The approved member has read-only directory access', async () => {
      await member.goto('/users')
      await member.getByLabel('Email', { exact: true }).fill(email)
      await member.getByLabel('Password', { exact: true }).fill(password)
      await button(member, 'Sign in').click()
      await expect(member).toHaveURL('/users')
      await expect(member.getByRole('heading', { name: 'Team', exact: true })).toBeVisible()
      await expect(member.getByRole('main')).toContainText('Alex Reyes')
      await expect(member.getByRole('main')).toContainText('Morgan Lee')
      await expect(button(member, 'Invite members')).toHaveCount(0)
      await expect(member.getByRole('button', { name: /^Actions for / })).toHaveCount(0)
      await expect(member.getByRole('tab', { name: /Pending|Invites/ })).toHaveCount(0)
    })
  } finally {
    await member.close()
  }
})
