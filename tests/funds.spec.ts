import { test, expect } from '@playwright/test'
test('mobile bond comparison, fund charts and payment settings', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  const base = await (await page.request.get('/api/quote?feed=practice&symbol=NVDA')).json()
  const end = Date.UTC(2026, 5, 1)
  const history = [
    { date: '2026-05-29', value: 4 },
    { date: '2026-06-01', value: 4.05 },
  ]
  await page.route('**/api/rates', (r) =>
    r.fulfill({
      json: {
        fed: history,
        curve: { '3M': history, '2Y': history, '10Y': history, '30Y': history },
        fedSource: 'New York Fed',
        treasurySource: 'US Treasury',
      },
    }),
  )
  let reinvest = false
  await page.route('**/api/me', (r) =>
    r.fulfill({ json: { defaultFeed: 'market', user: { id: 'test', name: 'Sample' }, admin: false } }),
  )
  await page.route('**/api/portfolio*', (r) =>
    r.fulfill({
      json: { cash: 10000000, trades: [], favorites: [], positions: [], orders: [], reinvest, income: [] },
    }),
  )
  await page.route('**/api/reinvest', (r) => {
    reinvest = r.request().postDataJSON().enabled
    return r.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/active*', (r) => r.fulfill({ json: [] }))
  await page.route('**/api/quote?feed=market*', (r) =>
    r.fulfill({
      json: {
        ...base,
        symbol: new URL(r.request().url()).searchParams.get('symbol'),
        isETF: true,
        currency: 'USD',
      },
    }),
  )
  await page.route('**/api/fund?*', (r) =>
    r.fulfill({
      json: {
        prices: Array.from({ length: 731 }, (_, i) => ({ time: end - (730 - i) * 86400000, price: 100 })),
        events: [{ time: end - 86400000, amount: 5 }],
      },
    }),
  )
  await page.goto('/#analyze')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  const fit = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await click('Bonds')
  await expect(page.locator('.fundgrid article')).toHaveCount(12)
  await expect(page.locator('.fundtrend').first()).toContainText('5.00%')
  await fit()
  await expect(page.locator('.rateboard')).toContainText('+5 bp')
  await expect(page.locator('.funds input[type=range]')).toHaveCount(0)
  await click('View BND chart')
  await expect(page.getByRole('button', { name: 'Total return', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.locator('.detail')).toContainText('$500.00')
  await fit()
  await page.getByLabel('Compare with 10Y Treasury yield').check()
  await expect(page.locator('.detail')).toContainText('Green shows cumulative')
  await click('Yield history')
  await click('Distributions')
  await expect(page.locator('.detail')).toContainText('$5.0000')
  await fit()
  await click('Price')
  await expect(page.locator('.timeframe')).toBeVisible()
  await click('Portfolio')
  const setting = page.getByLabel('Automatically reinvest future ETF income')
  await setting.click()
  await expect(setting).toBeEnabled()
  await expect(setting).toBeChecked()
  await expect.poll(() => reinvest).toBe(true)
  await click('My account')
  await expect(page.getByText('Rate simulator')).not.toBeVisible()
  await page.locator('.advanced summary').click()
  await click('Rate simulator')
  await page.locator('.simulator input').fill('1')
  await expect(page.locator('.simulator')).toContainText('5.05%')
  await expect(page.locator('.simulator')).toContainText('-6.00%')
  await fit()
})

test('reinvestment consent persists privately in the Market wallet', async ({ request }) => {
  const headers = { Origin: 'http://localhost:3100' }
  const toggle = (enabled: boolean, feed = 'market') =>
    request.post('/api/reinvest?feed=' + feed, { headers, data: { enabled } })
  expect((await toggle(true)).status()).toBe(401)
  const data = {
    email: crypto.randomUUID() + '@example.com',
    password: crypto.randomUUID(),
    name: 'Local Tester',
  }
  const register = () => request.post('/api/auth/sign-up/email', { headers, data })
  let signup = await register()
  if (signup.status() === 429) {
    // The browser suite shares one IP and Better Auth's signup window.
    const waitSeconds = Number(signup.headers()['retry-after'] || 10)
    await new Promise((resolve) => setTimeout(resolve, (waitSeconds + 1) * 1000))
    signup = await register()
  }
  expect(signup.ok(), `Signup returned HTTP ${signup.status()}`).toBe(true)
  const wallet = async (feed = 'market') => (await request.get('/api/portfolio?feed=' + feed)).json()
  expect((await wallet()).reinvest).toBe(false)
  expect((await toggle(true, 'practice')).status()).toBe(400)
  expect((await toggle(true)).ok()).toBe(true)
  expect((await wallet()).reinvest).toBe(true)
  expect((await wallet('practice')).income).toBeUndefined()
  expect((await toggle(false)).ok()).toBe(true)
  expect((await wallet()).reinvest).toBe(false)
})
