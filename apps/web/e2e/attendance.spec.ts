import { expect, test, type Page } from '@playwright/test'

const headers = { 'X-LeadsSync': '1' }
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })

test('an account holder manages attendance and users can edit their own shifts', async ({
  page,
  browser,
  baseURL,
}) => {
  // Keep the Monday–Wednesday run in one calendar row regardless of when the suite runs.
  const now = new Date('2026-12-10T12:00:00Z')
  await page.clock.setFixedTime(now)
  const member = await browser.newPage({ baseURL, serviceWorkers: 'block' })
  await member.clock.setFixedTime(now)

  try {
    await test.step('Register a workspace and invite a user into a separate session', async () => {
      const registration = await page.request.post('/api/register', {
        headers,
        data: {
          name: 'Alex Cruz',
          email: crypto.randomUUID() + '@example.test',
          password: crypto.randomUUID(),
          kind: 'company',
          workspaceName: 'Studio',
        },
      })
      expect(registration.status()).toBe(204)
      await page.goto('/app')
      await button(page, 'Expand workspace navigation').click()
      await expect(button(page, 'Workspace menu')).toHaveCount(0)
      await expect(button(page, /^My tasks/)).toHaveCount(0)
      await page.getByRole('link', { name: 'Team', exact: true }).click()
      await expect(page).toHaveURL('/users')
      await button(page, 'Invite members').click()
      await button(page, 'Create invite link').click()
      const link = await page.getByLabel('Private invitation link').inputValue()
      expect(new URL(link).origin).toBe(baseURL)
      await page.keyboard.press('Escape')
      await page.getByTestId('workspace-navigation-toggle').click()
      await member.goto(link)
      await member.getByLabel('Full name').fill('Sam Reyes')
      await member.getByLabel('Email', { exact: true }).fill(crypto.randomUUID() + '@example.test')
      await member.getByLabel('Password', { exact: true }).fill(crypto.randomUUID())
      await button(member, 'Join workspace').click()
      await expect(member.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    })

    await test.step('Open Attendance by keyboard and restore the selected page through history', async () => {
      const toggle = page.getByTestId('workspace-navigation-toggle')
      const link = page.getByRole('link', { name: 'Attendance' })
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(link).toHaveCount(0)
      await toggle.press('Enter')
      await page.keyboard.press('Tab')
      await expect(link).toBeFocused()
      await link.press('Enter')
      await expect(page).toHaveURL('/attendance')
      await expect(link).toHaveAttribute('aria-current', 'page')
      await page.reload()
      await expect(page).toHaveURL('/attendance')
      await expect(toggle).toHaveAttribute('aria-expanded', 'true')
      await toggle.click()
      await expect(toggle).toContainText('Attendance')
      await button(page, 'Collapse sidebar').click()
      await expect(toggle).toHaveAccessibleName('Expand workspace navigation, current page: Attendance')
      await toggle.click()
      await expect(link).toBeVisible()
      await button(page, 'Expand sidebar').click()
      await page.goBack()
      await expect(page).toHaveURL('/users')
      await expect(page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible()
      await page.goForward()
      await expect(page).toHaveURL('/attendance')
      await button(page, 'Next month').click()
      await expect(button(page, 'January 2027')).toBeVisible()
      await button(page, 'Previous month').click()
      await expect(button(page, 'December 2026')).toBeVisible()
    })

    await test.step('Plot one shift and a three-day remote schedule for the invited user', async () => {
      await button(page, 'Plot a shift on 2026-12-07').click()
      await expect(page.getByLabel('From', { exact: true })).toHaveValue('2026-12-07')
      await page.getByRole('textbox', { name: 'Note' }).fill('Planning')
      await button(page, 'Plot shift').click()
      const planning = button(page, /^Alex Cruz .*Planning$/)
      await expect(planning).toHaveAttribute('data-date', '2026-12-07')
      await planning.dragTo(button(page, 'View 2026-12-09'))
      await expect(planning).toHaveAttribute('data-date', '2026-12-09')

      await button(page, 'Plot a shift on 2026-12-14').click()
      await page.getByRole('combobox', { name: 'Member' }).selectOption({ label: 'Sam Reyes' })
      await page.getByLabel('To', { exact: true }).fill('2026-12-16')
      await button(page, 'Remote').click()
      await page.getByRole('textbox', { name: 'Note' }).fill('Support')
      await button(page, 'Plot shift').click()
      await expect(button(page, /^Sam Reyes .*Remote .*Support$/)).toBeVisible()
      await page.getByRole('tab', { name: 'Summary' }).click()
      await expect(page.getByText('2 of 2 members plotted')).toBeVisible()
      await expect(page.getByText(/Sam Reyes .*3d$/)).toBeVisible()
    })

    await test.step('The invited user can edit their run but cannot change another shift', async () => {
      await member.setViewportSize({ width: 390, height: 844 })
      await button(member, 'Open navigation').click()
      await button(member, 'Expand workspace navigation').click()
      await member.getByRole('link', { name: 'Attendance' }).click()
      await expect(member.getByRole('navigation', { name: 'Workspace' })).toBeHidden()
      await expect(member).toHaveURL('/attendance')
      const otherShift = button(member, /^Alex Cruz .*Planning$/)
      await expect(otherShift).toHaveAttribute('draggable', 'false')
      await expect(member.getByRole('tab', { name: 'Summary' })).toHaveCount(0)
      await expect(button(member, 'Lock plotting')).toHaveCount(0)
      await expect(button(member, 'Holidays')).toHaveCount(0)
      await otherShift.click()
      await expect(button(member, 'Edit shift')).toHaveCount(0)
      await button(member, /^Sam Reyes .*Support$/).click()
      await expect(button(member, 'All 3 days')).toHaveAttribute('aria-pressed', 'true')
      await member.getByRole('textbox', { name: 'Note' }).fill('Client calls')
      await button(member, 'Save changes').click()
      await expect(button(member, /^Sam Reyes .*Client calls$/)).toBeVisible()

      const calendar = await page.request.get('/api/attendance?month=2026-12')
      expect(calendar.ok()).toBeTruthy()
      const { entries } = await calendar.json()
      expect(entries).toMatchObject([
        { date: '2026-12-09', note: 'Planning' },
        { date: '2026-12-14', note: 'Client calls', type: 'remote' },
        { date: '2026-12-15', note: 'Client calls', type: 'remote' },
        { date: '2026-12-16', note: 'Client calls', type: 'remote' },
      ])
      const denied = await member.request.delete('/api/attendance/' + entries[0].id, { headers })
      expect(denied.status()).toBe(403)
      await member.setViewportSize({ width: 1280, height: 800 })
    })

    await test.step('The user’s schedule color survives a reload', async () => {
      await button(member, 'Pick your schedule color').click()
      await button(member, 'Use #7c3aed').click()
      await button(member, 'Save color').click()
      await expect(member.getByRole('dialog')).toBeHidden()
      await member.reload()
      await button(member, 'Pick your schedule color').click()
      await expect(member.getByLabel('Custom color')).toHaveValue('#7c3aed')
      await member.keyboard.press('Escape')
    })

    await test.step('Publish a workspace holiday and lock the month across sessions', async () => {
      await button(page, 'Holidays').click()
      const holidays = page.getByRole('dialog')
      await holidays.getByLabel('Date').fill('2026-12-11')
      await holidays.getByLabel('Holiday name').fill('Studio day')
      await holidays.getByRole('button', { name: 'Save holiday' }).click()
      await expect(button(page, 'View 2026-12-11, Studio day')).toBeVisible()
      await button(page, 'Lock plotting').click()
      await page.getByRole('dialog').getByRole('button', { name: 'Lock plotting' }).click()
      await expect(button(page, 'Unlock plotting')).toBeVisible()
      await member.reload()
      await expect(button(member, 'View 2026-12-11, Studio day')).toBeVisible()
      await expect(button(member, /^Sam Reyes .*Client calls$/)).toHaveAttribute('draggable', 'false')
      await expect(button(member, 'Plot a shift on 2026-12-14')).toHaveCount(0)
      const unlock = await member.request.post('/api/attendance/unlock', {
        headers,
        data: { month: '2026-12' },
      })
      expect(unlock.status()).toBe(403)
      const locked = await member.request.post('/api/attendance', {
        headers,
        data: { date: '2026-12-17', startTime: '08:00', endTime: '12:00', note: 'Blocked' },
      })
      expect(locked.status()).toBe(423)
      await button(page, 'Unlock plotting').click()
      await page.getByRole('dialog').getByRole('button', { name: 'Unlock plotting' }).click()
      await expect(button(page, 'Lock plotting')).toBeVisible()
      await member.reload()
      await expect(button(member, /^Sam Reyes .*Client calls$/)).toHaveAttribute('draggable', 'true')
    })
  } finally {
    await member.close()
  }
})
