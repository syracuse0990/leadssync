import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Project, Snapshot } from '../src/types'

const tree = (page: Page) => page.getByRole('navigation', { name: 'Projects', exact: true })
const action = (page: Page, name: string) => tree(page).getByRole('button', { name, exact: true })
const projectNames = (page: Page) => tree(page).locator('.project-branch-name > span')
const modules = (page: Page, project: string) =>
  tree(page)
    .getByRole('list', { name: project + ' modules', exact: true })
    .getByRole('link')
const before = (source: Locator, target: Locator) =>
  source.dragTo(target, { targetPosition: { x: 24, y: 4 } })

test('project drags stay within the starred or regular group and unstar restores manual order', async ({
  page,
}) => {
  const web = 'Website Redesign'
  const mobile = 'Mobile App'
  const brand = 'Brand Identity'
  const marketing = 'Marketing Q4'
  const button = (name: string) => action(page, name)
  const names = projectNames(page)
  await page.goto('/demo')
  await expect(names).toHaveText([web, mobile, brand, marketing])
  await expect(button('Unstar ' + web)).toBeVisible()
  const originalUrl = page.url()

  await before(button(marketing), button(mobile))
  await expect(names).toHaveText([web, marketing, mobile, brand])
  await button('Star ' + brand).click()
  await expect(names).toHaveText([brand, web, marketing, mobile])
  await button('Star ' + mobile).click()
  await expect(names).toHaveText([mobile, brand, web, marketing])
  await before(button(web), button(mobile))
  await expect(names).toHaveText([web, mobile, brand, marketing])
  await before(button(marketing), button(web))
  await expect(names).toHaveText([web, mobile, brand, marketing])
  await expect(button('Star ' + marketing)).toBeVisible()
  await expect(page).toHaveURL(originalUrl)

  await page.reload()
  await expect(names).toHaveText([web, mobile, brand, marketing])
  await button('Unstar ' + mobile).click()
  await expect(names).toHaveText([web, brand, marketing, mobile])
  await button('Unstar ' + brand).click()
  await expect(names).toHaveText([web, marketing, mobile, brand])
  await button(marketing).press('Alt+ArrowUp')
  await expect(names).toHaveText([web, marketing, mobile, brand])
})

test('module drag and keyboard sorting preserve the active link and reject cross-project drops', async ({
  page,
}) => {
  const web = 'Website Redesign'
  const mobile = 'Mobile App'
  const links = modules(page, web)
  const login = links.filter({ hasText: 'Login API' })
  const general = links.filter({ hasText: 'General' })
  const active = links.filter({ hasText: 'Payment flow' })
  const url = '/demo/website-redesign/payment-flow/'
  await page.goto('/demo')
  const input = page.getByLabel('Module name')
  for (const [name, display] of [
    ['login API', 'Login API'],
    ['checkout', 'Checkout'],
  ]) {
    await action(page, 'Add module to ' + web).click()
    await input.pressSequentially(name)
    await expect(input).toHaveValue(display)
    await page.getByRole('button', { name: 'Create module', exact: true }).click()
  }
  await expect(links).toHaveText(['General', 'Login API', 'Checkout'])
  await action(page, 'Manage Checkout').click()
  await input.fill('payment flow')
  await expect(input).toHaveValue('Payment flow')
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(url)
  await expect(active).toHaveAttribute('aria-current', 'page')
  await expect(login).toHaveAttribute('href', '/demo/website-redesign/login-api/')

  await before(active, general)
  await expect(links).toHaveText(['Payment flow', 'General', 'Login API'])
  await active.press('Alt+ArrowDown')
  await expect(links).toHaveText(['General', 'Payment flow', 'Login API'])
  await action(page, 'Expand ' + mobile).click()
  const other = modules(page, mobile)
  await expect(other).toHaveText(['General'])
  await before(login, other.first())
  await expect(other).toHaveText(['General'])
  await expect(links).toHaveText(['General', 'Payment flow', 'Login API'])
  await expect(page).toHaveURL(url)
  await page.reload()
  await expect(links).toHaveText(['General', 'Payment flow', 'Login API'])
  await expect(active).toHaveAttribute('aria-current', 'page')
})

async function save(page: Page, path: string, act: () => Promise<void>) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) => res.request().method() === 'PUT' && new URL(res.url()).pathname === path,
    ),
    act(),
  ])
  expect(response.status(), path).toBe(204)
  await expect(tree(page)).toHaveAttribute('aria-busy', 'false')
}

test('signed-in ordering and stars persist separately in the workspace snapshot', async ({ page }) => {
  const headers = { 'X-LeadsSync': '1' }
  const register = await page.request.post('/api/register', {
    headers,
    data: {
      name: 'Casey Reed',
      email: crypto.randomUUID() + '@example.test',
      password: crypto.randomUUID(),
      workspaceName: 'Order checks',
    },
  })
  expect(register.ok()).toBe(true)
  async function createProject(name: string, key: string): Promise<Project> {
    const res = await page.request.post('/api/projects', {
      headers,
      data: { name, key, color: '#7761e7', description: '' },
    })
    expect(res.ok()).toBe(true)
    return res.json()
  }
  const studio = await createProject('Studio', 'STU')
  const accounts = await createProject('Accounts', 'ACC')
  const brand = await createProject('Brand', 'BRD')
  const path = '/api/projects/' + studio.id + '/modules'
  const added = await page.request.post(path, { headers, data: { name: 'design system' } })
  expect(added.ok()).toBe(true)
  await page.goto('/studio/general/')
  const names = projectNames(page)
  const links = modules(page, studio.name)
  await expect(names).toHaveText(['Studio', 'Accounts', 'Brand'])
  await expect(links).toHaveText(['General', 'Design system'])
  await save(page, '/api/projects/order', () => action(page, 'Brand').press('Alt+ArrowUp'))
  await expect(names).toHaveText(['Studio', 'Brand', 'Accounts'])
  await save(page, path + '/order', () => links.last().press('Alt+ArrowUp'))
  await expect(links).toHaveText(['Design system', 'General'])
  for (const project of [brand, accounts]) {
    await save(page, '/api/projects/' + project.id + '/star', () =>
      action(page, 'Star ' + project.name).click(),
    )
    await expect(names.first()).toHaveText(project.name)
  }
  const response = await page.request.get('/api/workspace')
  expect(response.ok()).toBe(true)
  const data: Snapshot = await response.json()
  expect(data.projects.map((p) => p.id)).toEqual([studio.id, brand.id, accounts.id])
  expect(data.projects[0].modules.map((m) => m.name)).toEqual(['Design system', 'General'])
  expect(data.starredProjects).toEqual([accounts.id, brand.id])
  await page.reload()
  await expect(names).toHaveText(['Accounts', 'Brand', 'Studio'])
  await expect(links).toHaveText(['Design system', 'General'])
  await expect(links.last()).toHaveAttribute('aria-current', 'page')

  await page.route('**/api/projects/*/star', (route) =>
    route.fulfill({ status: 503, json: { error: 'Could not save star.' } }),
  )
  await action(page, 'Unstar Brand').click()
  await expect(page.getByText('Could not save star.')).toBeVisible()
  await expect(names).toHaveText(['Accounts', 'Brand', 'Studio'])
})
