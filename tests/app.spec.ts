import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const pass = randomUUID()
async function register(page: Page, email: string) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByText('New here? Create account').click()
  await page.getByLabel('Name', { exact: true }).fill('Demo User')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(pass)
  const submit = page.getByRole('button', { name: 'Create account', exact: true })
  const response = page.waitForResponse((r) => r.url().endsWith('/api/auth/sign-up/email'))
  await submit.click()
  const result = await response
  if (result.status() === 429) {
    // The tests share one IP. Respect Better Auth's signup window.
    await new Promise((resolve) =>
      setTimeout(resolve, 1000 * (1 + Number(result.headers()['retry-after'] || 10))),
    )
    await submit.click()
  }
  await expect(page.getByRole('button', { name: 'My account' })).toBeVisible()
}
async function trade(page: Page, side: string, shares: string) {
  await page.getByRole('button', { name: side, exact: true }).click()
  await page.locator('#qty').fill(shares)
  await page.getByText('Review order').click()
  await page.getByText('Confirm paper ' + side.toLowerCase()).click()
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(page.locator('.recent tbody tr, .replay tbody tr').first().locator('.tag')).toHaveText(side)
}
test('personal account, watchlist, buy and sell, chart, sign back in', async ({ page }) => {
  const email = randomUUID() + '@example.com'
  page.on('pageerror', (err) => {
    throw err
  })
  await register(page, email)
  await page.getByRole('textbox', { name: 'Search symbol or company' }).fill('Apple')
  await page.locator('.result').first().click()
  await expect(page.locator('.ticket h2')).toHaveText('Trade AAPL')
  await page.locator('.quote .star').click()
  await page.getByText('Watchlist', { exact: true }).click()
  await expect(page.locator('#list')).toContainText('AAPL')
  await trade(page, 'Buy', '10')
  await trade(page, 'Sell', '3')
  await expect(page.locator('.sell-marker')).toHaveCount(1)
  await expect(page.locator('.buy-marker')).toHaveCount(1)
  await expect(page.locator('.chart g rect,.trade-tip')).toHaveCount(0)
  for (const side of ['Buy', 'Sell']) {
    const marker = page.locator('.' + side.toLowerCase() + '-marker')
    await marker.scrollIntoViewIfNeeded()
    const rect = (await marker.boundingBox())!
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await expect(page.locator('.trade-tip')).toContainText(side)
    const tip = (await page.locator('.trade-tip').boundingBox())!
    const dot = (await marker.locator('circle').boundingBox())!
    const center = dot.y + dot.height / 2
    expect(Math.min(Math.abs(tip.y - center), Math.abs(tip.y + tip.height - center))).toBeCloseTo(13, 0)
    expect(tip.x).toBeLessThanOrEqual(dot.x + dot.width / 2 + 1)
    expect(tip.x + tip.width).toBeGreaterThanOrEqual(dot.x + dot.width / 2 - 1)
    await expect(page.locator('.chart .tip')).toHaveCount(0)
    await page.mouse.move(0, 0)
    await expect(page.locator('.trade-tip')).toHaveCount(0)
  }
  await expect(page.locator('.recent .holding-actions')).toHaveCount(0)
  await expect(page.locator('.holdings tbody')).toContainText('AAPL')
  await page.locator('.totalRow').click()
  await expect(page.locator('.totalChart .buy-marker')).toHaveCount(1)
  await expect(page.locator('.totalChart .sell-marker')).toHaveCount(1)
  await expect(page.locator('.ticket')).toHaveCount(0)
  await page.getByText('S&P 500', { exact: true }).click()
  await expect(page.locator('.legend')).toContainText('S&P 500')
  await page.getByText('S&P 500', { exact: true }).click()
  await page.locator('.recent tbody tr').first().click()
  await expect(page.locator('.ticket h2')).toHaveText('Trade AAPL')
  await expect(page.locator('.chart')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('.trade-tip')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.trade-tip')).toHaveCount(0)
  await page.getByText('S&P 500', { exact: true }).click()
  await expect(page.locator('.legend')).toContainText('S&P 500')
  await page.locator('#theme').click()
  await page.getByRole('button', { name: 'Portfolio', exact: true }).click()
  await expect(page.locator('.totalChart .price')).toBeVisible()
  await expect(page.locator('tbody td').nth(1)).toHaveText('7')
  await expect(page.locator('tbody .percent')).toHaveCount(2)
  for (const side of ['Buy', 'Sell']) {
    await page.getByRole('button', { name: side + ' AAPL', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('Trade AAPL')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'My account' }).click()
  await page.getByText('Sign out').click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(pass)
  await page.locator('form button[type=submit]').click()
  await expect(page).not.toHaveURL(/#portfolio$/)
  await expect(page.locator('#theme')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.quote .star')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.recent tbody tr')).toHaveCount(2)
  await page.locator('.avatar').click()
  await page.locator('.advanced summary').click()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
})
test('server enforces ownership, idempotency, funds, shares and feed isolation', async ({
  page,
  context,
  browser,
}) => {
  const post = (body: unknown) =>
    page.request.post('/api/order?feed=practice', {
      data: body,
      headers: { Origin: 'http://localhost:3100' },
    })
  const endpoint = '/api/portfolio?feed=practice'
  expect((await page.request.get(endpoint)).status()).toBe(401)
  await register(page, randomUUID() + '@example.com')
  expect((await page.request.get('/api/usage')).status()).toBe(403)
  const { price } = await (await page.request.get('/api/quote?feed=practice&symbol=NVDA')).json()
  const buy = { symbol: 'NVDA', side: 'Buy', shares: 500, estimate: price, requestId: randomUUID() }
  expect((await post({ ...buy, price: 1 })).status()).toBe(400)
  expect((await post({ ...buy, shares: -1 })).status()).toBe(400)
  expect((await post({ ...buy, estimate: 1 })).status()).toBe(409)
  const attempts = await Promise.all([post(buy), post(buy)])
  expect(attempts.map((r) => r.status()).sort()).toEqual([200, 201])
  expect((await post({ ...buy, requestId: randomUUID(), shares: 100000 })).status()).toBe(409)
  const sell = { ...buy, side: 'Sell', shares: 400 }
  const sells = await Promise.all([
    post({ ...sell, requestId: randomUUID() }),
    post({ ...sell, requestId: randomUUID() }),
  ])
  expect(sells.map((r) => r.status()).sort()).toEqual([201, 409])
  const account = await (await context.request.get(endpoint)).json()
  expect(account.trades.length).toBe(2)
  expect(account.positions[0].shares).toBe(100)
  expect((await (await page.request.get('/api/portfolio?feed=market')).json()).trades).toHaveLength(0)
  const other = await browser.newPage()
  await register(other, randomUUID() + '@example.com')
  expect((await (await other.request.get(endpoint)).json()).trades).toHaveLength(0)
  await other.close()
})
test('phone supports small screens, themes and comparisons', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 })
  await page.goto('/')
  await page.locator('#theme').click()
  await page.getByText('VT', { exact: true }).click()
  await page.getByText('Nasdaq', { exact: true }).click()
  await expect(page.locator('.legend span')).toHaveCount(3)
  await expect(page.locator('body')).toHaveCSS('width', '360px')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('owner sees distinct browsers, accounts and loads after a D1 grant', async ({ page }) => {
  const { execFileSync } = await import('node:child_process')
  await register(page, randomUUID() + '@example.com')
  const me = await (await page.request.get('/api/me')).json()
  expect(me.admin).toBe(false)
  expect((await page.request.get('/api/usage')).status()).toBe(403)
  execFileSync(process.execPath, ['scripts/owner.mjs', 'test', me.user.id])
  await page.reload()
  await page.getByRole('button', { name: 'My account' }).click()
  await expect(page.getByText('Site activity')).toBeVisible()
  await expect(page.locator('.analytics tbody tr')).toHaveCount(3)
  const usage = async () => (await (await page.request.get('/api/usage')).json()).periods[0]
  const before = await usage()
  expect(before.users).toBeGreaterThan(0)
  const visit = () =>
    page.request.post('/api/visit', { data: { browser }, headers: { Origin: 'http://localhost:3100' } })
  const browser = randomUUID()
  await visit()
  await visit()
  const after = await usage()
  expect(after.loads).toBe(before.loads + 2)
  expect(after.browsers).toBe(before.browsers + 1)
})

test('polling refreshes the selected quote and stops when disabled', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('button', { name: 'Auto · 15s' }).click()
  const requested: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/api/quote?')) requested.push(r.url())
  })
  await page.clock.fastForward(15500)
  await expect.poll(() => requested.length).toBeGreaterThan(0)
  expect(requested[0]).toContain('symbol=NVDA')
  await page.locator('#list .identity b').filter({ hasText: /^AMD$/ }).click()
  await expect(page.locator('.quote .identity b')).toHaveText('AMD')
  await expect(page.locator('.poll-state')).toContainText('Last checked')
  await page.reload()
  await expect(page.locator('.toggle')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.quote .identity b')).toHaveText('AMD')
  requested.length = 0
  await page.clock.fastForward(15500)
  await expect.poll(() => requested.some((url) => url.includes('symbol=AMD'))).toBe(true)
  await page.getByRole('button', { name: 'Auto · 15s' }).click()
  const count = requested.length
  await page.clock.fastForward(16000)
  expect(requested.length).toBe(count)
})

test('market outage shows a warning and keeps sample prices out of the market account', async ({ page }) => {
  await page.route('**/api/*?feed=market*', (route) =>
    route.fulfill({ status: 503, json: { error: 'Prices unavailable.' } }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch feed. Current feed Practice' }).click()
  await expect(page.locator('.quote')).toContainText('Prices unavailable.')
  await expect(page.locator('.price')).toHaveCount(0)
  await page.getByRole('button', { name: 'Switch to practice', exact: true }).click()
  await expect(page.locator('.quote')).toContainText('Simulated prices')
})

test('Practice range changes retain comparisons, show dates and keep stock on the switch to Market', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'How do Practice and Market data differ?' }).click()
  await expect(page.locator('dialog')).toContainText('virtual money')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Search symbol or company' })
  for (const [name, ticker] of [
    ['SpaceX', 'SPCX'],
    ['Anthropic', 'ANT'],
  ]) {
    await input.fill(name)
    await expect(page.locator('.result').first()).toContainText(ticker)
    await input.press('Enter')
    await expect(page.locator('.ticket h2')).toHaveText('Trade ' + ticker)
  }
  await page.getByText('S&P 500', { exact: true }).click()
  await expect(page.locator('.legend span')).toHaveCount(2)
  const paths = new Set<string | null>()
  for (const period of ['1W', '1Y', '1M', '3M', '5Y', 'All', '1D']) {
    await page.getByRole('button', { name: period, exact: true }).click()
    await expect(page.locator('.range .active')).toHaveText(period)
    await expect(page.locator('.legend span')).toHaveCount(2)
    await expect(page.locator('.chart polyline')).toHaveCount(2)
    if (period !== '1D') await expect(page.locator('.dates')).toContainText(/\d{4}/)
    paths.add(await page.locator('.chart polyline').last().getAttribute('points'))
  }
  expect(paths.size).toBe(7)
  await page.getByText('1Y', { exact: true }).click()
  await expect(page.locator('.range .active')).toHaveText('1Y')
  await page.route('**/api/*?feed=market*', (route) =>
    route.fulfill({ status: 503, json: { error: 'Prices unavailable.' } }),
  )
  const switched = page.waitForRequest((req) => req.url().includes('quote?feed=market&symbol=ANT&period=1Y'))
  await page.locator('.badge').click()
  await switched
  await expect(page.locator('.quote')).toContainText('Prices unavailable.')
  await expect(page.locator('.price')).toHaveCount(0)
})

test('Practice search can continue in Market with the same query', async ({ page }) => {
  await page.route('**/api/*?feed=market*', (route) =>
    route.fulfill({ status: 503, json: { error: 'Prices unavailable.' } }),
  )
  await page.route('**/api/search?feed=market&q=Cisco', (route) =>
    route.fulfill({ json: [{ symbol: 'CSCO', name: 'Cisco Systems' }] }),
  )
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search symbol or company' }).fill('Cisco')
  await page.locator('.market-search').click()
  await expect(page.locator('.result').first()).toContainText('CSCO')
  await expect(page.locator('.badge')).toHaveText('Market data')
})

test('a transient Practice chart failure retries once and a persistent error leaves a way back', async ({
  page,
}) => {
  let attempts = 0
  await page.route('**/api/quote?feed=practice&symbol=NVDA&period=1Y', (route) => {
    attempts++
    return attempts === 1
      ? route.fulfill({ status: 503, json: { error: 'Temporarily unavailable' } })
      : route.continue()
  })
  await page.goto('/')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await expect(page.locator('.range .active')).toHaveText('1Y')
  expect(attempts).toBe(2)
  let failures = 0
  await page.route('**/api/quote?feed=practice&symbol=NVDA&period=1W', (route) => {
    failures++
    return route.fulfill({ status: 503, json: { error: 'Temporarily unavailable' } })
  })
  await page.getByRole('button', { name: '1W', exact: true }).click()
  await page.getByText('Return to 1D').click()
  await expect(page.locator('.range .active')).toHaveText('1D')
  expect(failures).toBe(2)
  const missing = await page.request.get('/api/quote?feed=practice&symbol=UNKNOWN')
  expect(missing.status()).toBe(404)
})

test('Replay saves fills at historical closes, enforces account and time boundaries and pauses during orders', async ({
  page,
  browser,
}) => {
  test.setTimeout(80000)
  const { execFileSync } = await import('node:child_process')
  const endpoint = '/api/replays'
  const post = (path: string, data: unknown) =>
    page.request.post(path, { data, headers: { Origin: 'http://localhost:3100' } })
  expect((await page.request.get(endpoint)).status()).toBe(401)
  await register(page, randomUUID() + '@example.com')
  const userId = (await (await page.request.get('/api/me')).json()).user.id
  expect(userId).toMatch(/^[A-Za-z0-9_-]+$/)
  expect((await post(endpoint, { symbol: 'AAPL', start: '2100-01-01' })).status()).toBe(400)
  expect((await post(endpoint, { symbol: 'AAPL', start: '2025-01-01', bars: [] })).status()).toBe(400)
  const id = randomUUID(),
    path = endpoint + '/' + id
  const bars = Array.from({ length: 24 }, (_, i) => ({
    time: Date.UTC(2025, 0, 2 + i),
    price: 10000 + 100 * i,
    benchmark: 500000 + 1000 * i,
  }))
  execFileSync(process.execPath, [
    'scripts/local.mjs',
    'd1',
    'execute',
    'apexpaper',
    '--local',
    '--persist-to',
    '.wrangler/e2e',
    '--command',
    "INSERT INTO replay_sessions(id,owner,symbol,start,created,bars) VALUES('" +
      id +
      "','" +
      userId +
      "','AAPL','2025-01-02',1,'" +
      JSON.stringify(bars) +
      "')",
  ])
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.locator('.avatar').click()
  await page.locator('.advanced summary').click()
  await button('Replay').click()
  await page.locator('.replay-saved button').first().click()
  await expect(page.locator('.replay-date')).toHaveText('Jan 2, 2025')
  await expect(page.locator('.replay')).not.toContainText('$123.00')
  await trade(page, 'Buy', '10')
  await button('Next day').click()
  await expect(page.locator('.replay-date')).toHaveText('Jan 3, 2025')
  await expect(page.locator('.stats')).toContainText('$100,010.00')
  await trade(page, 'Sell', '3')
  await expect(page.locator('.sell-marker')).toHaveCount(1)
  await expect(page.locator('.buy-marker')).toHaveCount(1)
  const state = async () => (await page.request.get(path)).json()
  const saved = await state()
  expect(saved.shares).toBe(7)
  expect(saved.cash).toBe(9930300)
  const order = { side: 'Sell', shares: 3, requestId: saved.trades[1].requestId }
  expect((await post(path, { cursor: 1, order })).status()).toBe(200)
  expect((await post(path, { cursor: 0, order: { ...order, requestId: randomUUID() } })).status()).toBe(409)
  expect(
    (await post(path, { cursor: 1, order: { ...order, shares: 8, requestId: randomUUID() } })).status(),
  ).toBe(409)
  expect(
    (
      await post(path, {
        cursor: 1,
        order: { ...order, shares: 100000, side: 'Buy', requestId: randomUUID() },
      })
    ).status(),
  ).toBe(409)
  expect((await post(path, { cursor: 1, order: { ...order, price: 1 } })).status()).toBe(400)
  expect((await post(path, { cursor: 30, order })).status()).toBe(400)
  expect((await state()).trades).toHaveLength(2)
  await button('5×').click()
  await button('Play').click()
  await expect(page.locator('.replay-date')).not.toHaveText('Jan 3, 2025')
  await page.locator('#qty').focus()
  await expect(button('Play')).toBeVisible()
  await button('Replays').click()
  await page.reload()
  await page.locator('.replay-saved button').first().click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await expect(page.locator('.ticket')).toContainText('7 owned')
  await page.setViewportSize({ width: 360, height: 810 })
  await button('20×').click()
  await button('Play').click()
  await expect(button('Next day')).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  for (const feed of ['market', 'practice']) {
    const data = await (await page.request.get('/api/portfolio?feed=' + feed)).json()
    expect(data.cash).toBe(10000000)
    expect(data.trades).toHaveLength(0)
  }
  const other = await browser.newPage()
  await register(other, randomUUID() + '@example.com')
  expect((await other.request.get(path)).status()).toBe(404)
  expect(
    (
      await other.request.post(path, { data: { cursor: 1 }, headers: { Origin: 'http://localhost:3100' } })
    ).status(),
  ).toBe(404)
  expect(await (await other.request.get(endpoint)).json()).toEqual([])
  await other.close()
})

test('Market ticket reviews queued orders and both directions of fixed and relative triggers', async ({
  page,
}) => {
  const orders: {
    id: string
    symbol: string
    side: string
    shares: number
    status: string
    target?: number
    created: number
  }[] = []
  const { triggerPrice } = await import('../shared')
  const base = await (await page.request.get('/api/quote?feed=practice&symbol=NVDA')).json()
  await page.route('**/api/me', (r) =>
    r.fulfill({ json: { defaultFeed: 'market', user: { id: 'fixture', name: 'Test' }, admin: false } }),
  )
  await page.route('**/api/portfolio?feed=market', (r) =>
    r.fulfill({
      json: {
        cash: 10000000,
        trades: [],
        favorites: [],
        orders,
        positions: [{ symbol: 'NVDA', basis: 100000, shares: 10 }],
      },
    }),
  )
  await page.route('**/api/active?feed=market', (r) => r.fulfill({ json: [] }))
  await page.route('**/api/quote?feed=market*', (r) =>
    r.fulfill({
      json: { ...base, marketState: 'closed', price: 12000, reason: 'Market closed.', eligible: false },
    }),
  )
  await page.route('**/api/orders?feed=market', (r) => {
    const { condition, ...body } = r.request().postDataJSON()
    expect(['id', 'shares', 'side', 'symbol']).toEqual(Object.keys(body).sort())
    const order = {
      ...body,
      ...condition,
      reservedCash: body.side === 'Buy' ? body.shares * (triggerPrice(condition) ?? 12000) : 0,
      target: triggerPrice(condition),
      status: 'pending',
      created: Date.now(),
    }
    orders.push(order)
    return r.fulfill({ status: 201, json: order })
  })
  await page.route('**/api/orders/*/cancel?feed=market', (r) => {
    const id = r.request().url().split('/').at(-2)
    orders.find((o) => o.id === id)!.status = 'cancelled'
    return r.fulfill({ json: { ok: true } })
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const type = page.getByLabel('Order type')
  await expect(type).toContainText('Next market open')
  await expect(page.locator('.order-fields .next-open time')).toContainText('9:30 AM ET')
  const confirm = async (label: string, expected: string, n: number) => {
    await button('Review order').click()
    await expect(page.locator('dialog')).toContainText(expected)
    await button(label).click()
    await expect(page.locator('.order-row')).toHaveCount(n)
  }
  await confirm('Queue buy', 'Next regular session', 1)
  await expect(page.locator('.summary')).toContainText('$99,880.00')
  await expect(page.locator('.summary')).toContainText('$101,200.00')
  await expect(page.locator('.order-book')).toContainText('Reserved cash $120.00')
  await button('Max').click()
  await expect(page.locator('#qty')).toHaveValue('832')
  await page.locator('#qty').fill('1')
  await expect(page.locator('.order-book .next-open time')).toHaveAttribute('datetime', /T1[34]:30:00.000Z/)
  await type.selectOption('percent')
  const percent = page.getByRole('textbox', { name: 'Percentage change' })
  await expect(button('Review order')).toBeDisabled()
  await percent.fill('100')
  await expect(button('Review order')).toBeDisabled()
  await percent.fill('10')
  await confirm('Create automatic buy', 'At or below $108.00', 2)
  await type.selectOption('price')
  const price = page.getByLabel('Target price in dollars')
  await price.fill('100')
  await confirm('Create automatic buy', 'At or below $100.00', 3)
  await button('Sell').click()
  await price.fill('150')
  await page.locator('#qty').fill('2')
  await confirm('Create automatic sell', 'At or above $150.00', 4)
  await type.selectOption('percent')
  await percent.fill('5')
  await expect(page.getByLabel('Reference')).toHaveValue('cost')
  await page.getByLabel('Reference').selectOption('last')
  await expect(page.locator('.trigger-preview')).toContainText('$126.00')
  await page.getByLabel('Reference').selectOption('cost')
  await confirm('Create automatic sell', 'At or above $105.00', 5)
  expect(orders.map((o) => o.target)).toEqual([null, 10800, 10000, 15000, 10500])
  await page.setViewportSize({ width: 360, height: 800 })
  await page.locator('.cancel-order').first().click()
  await expect(page.locator('.cancel-order')).toHaveCount(4)
  await expect(page.locator('.summary')).toContainText('$99,792.00')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.locator('.avatar').click()
  await page.locator('.advanced summary').click()
  await button('History').click()
  await expect(page.locator('.order-book')).toContainText('Cancelled')
  await expect(page.locator('.order-book')).toContainText('Pending orders 4')
})

test('Most active follows volume order and persists watchlist and sort preferences', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 })
  const ranking = (await (await page.request.get('/api/active?feed=practice')).json()) as { symbol: string }[]
  await page.goto('/')
  await page.getByText('Stock list').click()
  const rows = page.locator('#list .identity b')
  await expect(rows).toHaveCount(20)
  for (const count of [40, 60, ranking.length]) {
    await page.locator('#list .rows').evaluate((node) => (node.scrollTop = node.scrollHeight))
    await expect(rows).toHaveCount(count)
  }
  const symbols = await rows.allTextContents()
  expect(symbols).toEqual(ranking.map((s) => s.symbol))
  await expect(page.locator('#list .spark').first()).toBeVisible()
  await page.getByLabel('Sort by').selectOption('Symbol A–Z')
  await expect(rows.first()).toHaveText([...symbols].sort()[0])
  expect(new Set(symbols).size).toBe(symbols.length)
  await page.getByRole('button', { name: 'Watchlist', exact: true }).click()
  await expect(rows).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#list .tabs .active')).toHaveText('Watchlist')
  await page.getByRole('button', { name: 'Most active', exact: true }).click()
  await expect(page.getByLabel('Sort by')).toHaveValue('Symbol A–Z')
  await expect(rows.first()).toHaveText([...symbols].sort()[0])
  await page.getByRole('button', { name: 'Open Analyze' }).click()
  await expect(page).toHaveURL(/#analyze$/)
  await expect(page.locator('.performance tbody tr')).toHaveCount(20)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(page.locator('.performance tbody tr')).toHaveCount(40)
  const entry = page.locator('.browse-name button[aria-label^="View"]').nth(30)
  const symbol = await entry.locator('b').innerText()
  await entry.click()
  await expect(page.locator('.ticket h2')).toHaveText('Trade ' + symbol)
  await page.goBack()
  await expect(entry.locator('b')).toBeInViewport()
  await expect(entry.locator('b')).toHaveText(symbol)
})
test('Analyze filters, sorts all results, saves a favorite and buys from a phone with review', async ({
  page,
}) => {
  await register(page, randomUUID() + '@example.com')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Analyze').click()
  const prices = page.locator('.performance tbody tr')
  await expect(prices.first().locator('.return b')).toHaveCount(3)
  await button('Year').click()
  await expect(page.locator('th[aria-sort="descending"]')).toHaveText('Year')
  await expect(page.locator('.browse-info')).not.toContainText('Sorting')
  const changes = await prices.locator('td:nth-child(5) b').allTextContents()
  expect(changes.length).toBe(20)
  expect(changes.map(parseFloat)).toEqual(changes.map(parseFloat).sort((a, b) => b - a))
  await page.setViewportSize({ width: 360, height: 810 })
  await page.locator('#theme').click()
  await button('ETFs').click()
  await expect(page.locator('.etf')).toHaveCount(18)
  await page.getByLabel('Sort listings').selectOption('')
  await page.getByLabel('Filter listings').fill('Nasdaq')
  await expect(prices).toHaveCount(1)
  await expect(prices.first()).toContainText('QQQ')
  await button('Save QQQ to watchlist').click()
  await expect(button('Remove QQQ from watchlist')).toBeVisible()
  await button('Buy QQQ').click()
  await expect(page.getByRole('dialog', { name: 'Trade QQQ' })).toBeVisible()
  await page.locator('#qty').fill('2')
  await button('Review order').click()
  await expect(page.getByRole('dialog', { name: 'Review paper trade' })).toContainText('Buy 2 QQQ')
  const read = async () => (await page.request.get('/api/portfolio?feed=practice')).json()
  expect((await read()).trades).toHaveLength(0)
  await button('Confirm paper buy').click()
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(page.locator('#toast')).toContainText('Bought 2 QQQ')
  await expect(page).toHaveURL(/#analyze$/)
  expect((await read()).positions[0]).toMatchObject({ symbol: 'QQQ', shares: 2 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await prices.first().locator('.return').first().click()
  await expect(page.locator('.ticket h2')).toHaveText('Trade QQQ')
  await expect(page.locator('.buy-marker')).toHaveCount(1)
  await button('Analyze').click()
  await expect(page.getByLabel('Filter listings')).toHaveValue('Nasdaq')
  await expect(prices).toHaveCount(1)
})
test('Analyze retains day results during a history outage, retries and rejects oversized batches', async ({
  page,
}) => {
  const bad = '/api/performance?feed=practice&asOf=' + Date.now() + '&symbols='
  for (const symbols of ['BAD%26SYMBOL', Array(21).fill('SPY').join(',')]) {
    expect((await page.request.get(bad + symbols)).status()).toBe(400)
  }
  await page.route(
    '**/api/performance?*',
    (r) => r.fulfill({ status: 503, json: { error: 'History unavailable.' } }),
    { times: 1 },
  )
  await page.goto('/#analyze')
  await expect(page.getByRole('alert')).toContainText('history is unavailable')
  const first = page.locator('.performance tbody tr').first()
  await expect(first.locator('.return b')).toHaveCount(1)
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(first.locator('.return b')).toHaveCount(3)
  await page.getByRole('button', { name: 'Buy SPY' }).click()
  await page.getByRole('button', { name: 'Sign in to trade' }).click()
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible()
})

test('profile consent, Chinese and bond trading', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 820 })
  await register(page, randomUUID() + '@example.com')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const name = 'Tester' + randomUUID().slice(0, 6)
  const publicRows = async () => (await page.request.get('/api/rankings')).json()
  await button('Analyze').click()
  await button('Bonds').click()
  const trend = page.locator('.performance .spark polyline').first()
  await expect(trend).toBeVisible()
  const annual = await trend.getAttribute('points')
  await button('30D trend').click()
  await expect(trend).not.toHaveAttribute('points', annual!)
  await button('1Y trend').click()
  await expect(trend).toHaveAttribute('points', annual!)
  await button('Buy BND').click()
  await button('Review order').click()
  await button('Confirm paper buy').click()
  await expect(page.locator('dialog')).toHaveCount(0)
  await page.locator('.performance').getByRole('button', { name: 'Sell BND' }).click()
  await expect(page.locator('.segment .active')).toHaveText('Sell')
  await button('Review order').click()
  await button('Confirm paper sell').click()
  await expect(page.locator('dialog')).toHaveCount(0)
  await button('My account').click()
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await page.getByLabel('Display name', { exact: true }).fill(name)
  await page.locator('.profile-form select').selectOption('zh-CN')
  await page.getByRole('checkbox').check()
  await expect(page.getByRole('checkbox', { name: 'Share Market trade history' })).not.toBeChecked()
  await page.getByRole('checkbox', { name: 'Share Market trade history' }).check()
  await page.getByRole('checkbox', { name: 'Share realized gains and losses' }).check()
  await button('Save profile').click()
  await button('排行榜').click()
  await page.reload()
  await page.getByText(name, { exact: true }).click()
  await expect(page.locator('.rank-entry[open]')).toContainText('暂无持仓')
  const row = page.locator('.rankings article').filter({ hasText: name })
  await row.getByRole('button', { name: '查看交易记录' }).click()
  await expect(row).toContainText('暂无行情账户交易')
  await row.getByRole('button', { name: '收起交易记录' }).click()
  await expect(row).not.toContainText('暂无行情账户交易')
  expect((await publicRows()).find((r: any) => r.name === name)).toEqual({
    name,
    rank: 1,
    historyKey: expect.any(String),
    netWorth: 10000000,
    symbols: [],
    rules: [],
  })
  await button('我的账户').click()
  await page.getByRole('checkbox', { name: '加入公开排行榜' }).uncheck()
  await button('保存设置').click()
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(JSON.stringify(await publicRows())).not.toContain(name)
})

test('Analyze uses all available closes for short listings and preserves missing data', async ({ page }) => {
  await page.route('**/api/active?*', (r) =>
    r.fulfill({
      json: ['NEW', 'OLD', 'NONE'].map((symbol) => ({
        symbol,
        name: symbol,
        type: 'Stock',
        time: Date.now(),
        price: 12000,
        previous: 11500,
        volume: 10000,
      })),
    }),
  )
  await page.route('**/api/performance?*', (r) =>
    r.fulfill({
      json: [
        { symbol: 'NEW', year: null, week: null, annual: [10000, 11000, 11500], month: [11500] },
        { symbol: 'OLD', year: 15000, week: 11500, annual: [14000, 13000], month: [13000] },
        { symbol: 'NONE', year: null, week: null, annual: [], month: [] },
      ],
    }),
  )
  await page.goto('/#analyze')
  const row = page.locator('.performance tbody tr').filter({ hasText: 'NEW' })
  await expect(row.locator('.partial-year')).toContainText('+20.00%')
  await expect(row.locator('.all-trend')).toBeVisible()
  await expect(row.locator('polyline')).toHaveAttribute('points', /^\S+ \S+ \S+ \S+$/)
  await expect(
    page.locator('.performance tbody tr').filter({ hasText: 'NONE' }).locator('td:nth-child(5)'),
  ).toContainText('—')
  await page.getByRole('button', { name: 'Year', exact: true }).click()
  await expect(page.locator('.performance tbody tr').first()).toContainText('NEW')
  await page.setViewportSize({ width: 360, height: 810 })
  await expect(row.locator('.partial-year small')).toHaveText('All')
  await page.getByRole('button', { name: '30D trend' }).click()
  await expect(row.locator('.all-trend')).toHaveCount(0)
  await expect(row.locator('polyline')).toHaveAttribute('points', /^\S+ \S+$/)
})
test('Market scrolling fetches beyond 180, retries, deduplicates and stops on both pages', async ({
  page,
}) => {
  test.setTimeout(90000)
  const stock = (i: number) => ({
    symbol: 'T' + i,
    name: 'Company ' + i,
    price: 12000,
    previous: 10000,
    type: 'Stock',
    time: Date.now(),
    volume: 20000 - i,
  })
  await page.setViewportSize({ width: 375, height: 812 })
  await page.addInitScript(() => localStorage.setItem('apex-trading-feed', 'market'))
  await page.route('**/api/active?*', (r) =>
    r.fulfill({ json: Array.from({ length: 180 }, (_, i) => stock(i)) }),
  )
  await page.route('**/api/performance?*', (r) => r.fulfill({ json: [] }))
  await page.route('**/api/quote?*', (r) => r.fulfill({ status: 503, json: { error: 'Unavailable' } }))
  let calls = 0
  await page.route('**/api/series?*', (r) => r.fulfill({ json: {} }))
  await page.route('**/api/discover?*', (r) => {
    calls++
    if (calls === 1) return r.fulfill({ status: 503, json: { error: 'Unavailable' } })
    return r.fulfill({
      json: { stocks: [stock(179), stock(180), stock(181)], more: false, moreStocks: false },
    })
  })
  for (const analyze of [false, true]) {
    await page.goto(analyze ? '/#analyze' : '/')
    if (analyze) await page.reload()
    const rows = page.locator(analyze ? '.performance tbody tr' : '#list .identity b')
    await expect(rows).toHaveCount(20)
    for (let n = 40; n <= 180; n += 20) {
      if (analyze) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      else await page.locator('#list .rows').evaluate((e) => (e.scrollTop = e.scrollHeight))
      await expect(rows).toHaveCount(n)
    }
    if (analyze) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    else {
      await page.locator('#list .rows').evaluate((e) => (e.scrollTop = e.scrollHeight))
      await page.getByRole('button', { name: 'Retry loading listings' }).click()
    }
    await expect(rows).toHaveCount(182)
    await expect(rows.last()).toContainText('T181')
    await expect(page.getByText('All 182 listings shown')).toBeVisible()
  }
  expect(calls).toBe(3)
})

test('CAD account opens once and reviews Canadian and US fees on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.route('**/api/cad/active', (r) => r.fulfill({ json: [] }))
  await page.route('**/api/cad/quote?*', (route) =>
    route.fulfill({
      json: {
        symbol: new URL(route.request().url()).searchParams.get('symbol'),
        price: 10000,
        name: 'Royal Bank',
        previous: 9900,
        open: 9950,
        high: 10000,
        low: 9950,
        volume: 100000,
        points: [
          { time: 1700000000000, price: 9950 },
          { time: 1700000300000, price: 10000 },
        ],
        eligible: true,
        time: Date.now(),
        currency: 'CAD',
        exchange: 'TOR',
        ...(route.request().url().includes('AAPL')
          ? {
              currency: 'USD',
              exchange: 'NMS',
              name: 'Apple',
              fx: { rate: 14000, date: '2026-12-24', previous: 13900 },
            }
          : {}),
      },
    }),
  )
  await register(page, randomUUID() + '@example.org')
  await page.getByRole('button', { name: 'My account' }).click()
  await page.getByRole('button', { name: /RBC GoSmart/ }).click()
  await expect(page.getByText('C$100,000.00').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /Switch account/ })).toHaveCount(0)
  await page.getByText('Compare US currency conversion costs').click()
  await page.getByLabel('Trade amount (USD)').fill('25000')
  await expect(page.locator('.cadFx')).toContainText('C$400.00')
  await expect(page.locator('.cadFx')).toContainText('C$800.00')
  await expect(page.getByText('C$99,900.00')).toBeVisible()
  await page.getByRole('button', { name: 'Save RY.TO to watchlist' }).click()
  await expect(page.getByRole('button', { name: 'Remove RY.TO from watchlist' })).toBeVisible()
  await page.getByRole('button', { name: '5Y', exact: true }).click()
  await page.getByRole('button', { name: /VFV · S&P/ }).click()
  await expect(page.locator('.legend span')).toHaveCount(2)
  await page.getByText('Review order').click()
  await expect(page.locator('dialog')).toContainText('C$0.00')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'US · USD + FX', exact: true }).click()
  await expect(page.getByText('C$99,857.70')).toBeVisible()
  await page.getByRole('button', { name: 'Max', exact: true }).click()
  await expect(page.locator('#qty')).toHaveValue('706')
  await page.getByRole('button', { name: 'Add one share' }).click()
  await expect(page.getByText('Insufficient cash.')).toBeVisible()
  await page.locator('#qty').fill('1')
  await page.getByText('Review order').click()
  await expect(page.locator('dialog')).toContainText('C$2.30')
  await expect(page.locator('dialog')).toContainText('US$100.00')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByText('Estimated FX fee')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save AAPL to watchlist' })).toBeVisible()
  await page.getByRole('button', { name: 'Watchlist', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove RY.TO from watchlist' }).first()).toBeVisible()
  expect((await (await page.request.get('/api/portfolio?feed=market')).json()).favorites).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('CAD navigation keeps Analyze, order reviews, history and portfolio separate from USD', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const time = Date.now() - 10000
  const row = {
    symbol: 'RY.TO',
    name: 'Royal Bank',
    type: 'Stock',
    price: 11000,
    previous: 10500,
    time,
    volume: 100,
  }
  const book = {
    cash: 9990000,
    fees: 0,
    version: 1,
    favorites: [],
    holdings: [{ symbol: 'RY.TO', shares: 1, basis: 10000 }],
    history: [
      {
        ...row,
        id: 1,
        requestId: 'fill',
        quantity: 1,
        created: time,
        quoteTime: time,
        settled: 10000,
        price: 10000,
        fee: 0,
        cash: 9990000,
      },
    ],
  }
  await page.route('**/api/cad/ledger', (route) => route.fulfill({ json: { account: book } }))
  await page.route('**/api/cad/active', (route) =>
    route.fulfill({ json: [row, { ...row, symbol: 'ZAG.TO', name: 'Aggregate bond ETF', type: 'ETF' }] }),
  )
  await page.route('**/api/cad/discover?*', (route) =>
    route.fulfill({ json: { stocks: [], more: false, moreStocks: false } }),
  )
  await page.route('**/api/cad/performance?*', (route) =>
    route.fulfill({
      json: ['ZAG.TO', 'RY.TO'].map((symbol) => ({
        symbol,
        month: [9900],
        annual: [9900],
        year: 9000,
        week: 10000,
      })),
    }),
  )
  const seriesPoints = [
    { time: time - 60000, price: 10500 },
    { time, price: 11000 },
  ]
  await page.route('**/api/series?*', (r) =>
    r.fulfill({ json: { 'RY.TO': seriesPoints, 'XIU.TO': seriesPoints, 'ZAG.TO': seriesPoints } }),
  )
  await page.route('**/api/cad/quote?*', (route) =>
    route.fulfill({
      json: {
        ...row,
        symbol: new URL(route.request().url()).searchParams.get('symbol'),
        currency: 'CAD',
        exchange: 'TOR',
        ...(route.request().url().includes('AAPL')
          ? {
              currency: 'USD',
              exchange: 'NMS',
              name: 'Apple',
              fx: { rate: 14000, date: '2026-12-24', previous: 13900 },
            }
          : {}),
        eligible: true,
        open: 10500,
        low: 10500,
        high: 11000,
        points: [
          { time: time - 60000, price: 10500 },
          { time, price: 11000 },
        ],
      },
    }),
  )
  await register(page, randomUUID() + '@example.com')
  await page.route('**/api/active?feed=market', (route) =>
    route.fulfill({ json: [{ ...row, symbol: 'AAPL', name: 'Apple' }] }),
  )
  await page.route('**/api/discover?*', (route) =>
    route.fulfill({ json: { stocks: [], more: false, moreStocks: false } }),
  )
  await page.route('**/api/performance?*', (route) =>
    route.fulfill({ json: [{ symbol: 'AAPL', month: [9900], annual: [9900], year: 9000, week: 10000 }] }),
  )
  await expect(page.getByRole('button', { name: /Open CAD account/ })).toHaveCount(0)
  await button('My account').click()
  await page.getByRole('button', { name: /RBC GoSmart/ }).click()
  await button('Analyze').click()
  await expect(page).toHaveURL(/#cad\/analyze$/)
  await expect(page.locator('.performance')).toContainText('C$110.00')
  await button('US · USD + FX').click()
  await expect(button('Buy AAPL')).toBeVisible()
  await expect(page.locator('.performance')).not.toContainText('C$110.00')
  await expect(page.locator('.performance')).toContainText('10.00%')
  await button('Buy AAPL').click()
  await button('Review order').click()
  await expect(page.locator('dialog')).toContainText('US$110.00')
  await expect(page.locator('dialog')).toContainText('C$2.53')
  await expect(page.locator('dialog')).toContainText('C$-156.53')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await button('Canada · CAD').click()
  await expect(button('Sell RY.TO')).toBeVisible()
  await button('Bonds').click()
  await button('Buy ZAG.TO').click()
  await button('Review order').click()
  await expect(page.locator('dialog')).toContainText('Buy 1 ZAG.TO')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await button('Portfolio').click()
  await expect(page.locator('.totalChart .price')).toHaveText('C$100,010.00')
  await expect(page.locator('.cad .holdings tbody')).toContainText('C$10.00')
  await expect(page.locator('.cadStats')).toContainText('C$100,010.00')
  await button('Sell RY.TO').click()
  await button('Review order').click()
  await expect(page.locator('dialog')).toContainText('Sell 1 RY.TO')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('.cad .spread .link').click()
  await expect(page).toHaveURL(/#cad\/history$/)
  await page.reload()
  await page.locator('.cad .history tbody button').click()
  await expect(page.locator('.buy-marker')).toHaveCount(1)
  await expect(page.locator('.cad .recent td .since-fill')).toHaveText('+10.00%')
  await page.locator('.totalRow').click()
  await expect(page.locator('.totalChart .price')).toHaveText('C$100,010.00')
  await expect(page.locator('.totalChart .buy-marker')).toHaveCount(1)
  await button('Rankings').click()
  await expect(page.getByText('Private CAD account')).toBeVisible()
  await expect(page.getByText('Rankings use your USD Market account only.')).toBeVisible()
  await button('My account').click()
  await page.locator('dialog .accountChoice').filter({ hasText: 'Practice' }).click()
  await expect(page.locator('.cad')).toHaveCount(0)
  await expect(page.locator('.summary')).toContainText('$100,000.00')
})

test('closed-market trends stay mounted and selecting a stock does not refresh every row', async ({
  page,
}) => {
  const time = Date.parse('2026-06-19T19:00Z')
  await page.clock.install({ time: new Date('2026-06-20T17:00Z') })
  await page.addInitScript(() => {
    localStorage.setItem('apex-trading-feed', 'market')
    localStorage.setItem('apex-polling', 'on')
  })
  const stocks = ['NVDA', 'MSFT'].map((symbol) => ({
    symbol,
    name: symbol,
    type: 'Stock',
    price: 11000,
    previous: 10000,
    time,
    volume: 100,
  }))
  const points = [
    { time: time - 600000, price: 10000 },
    { time, price: 11000 },
  ]
  let series = 0,
    active = 0,
    quotes = 0
  await page.route('**/api/active?*', (r) => {
    active++
    return r.fulfill({ json: stocks })
  })
  await page.route('**/api/series?*', (r) => {
    series++
    return r.fulfill({ json: { NVDA: points, MSFT: points } })
  })
  await page.route('**/api/quote?*', (r) => {
    quotes++
    const symbol = new URL(r.request().url()).searchParams.get('symbol')
    return r.fulfill({
      json: {
        ...stocks.find((s) => s.symbol === symbol),
        points,
        open: 10000,
        low: 10000,
        high: 11000,
        currency: 'USD',
        exchange: 'NMS',
        marketState: 'closed',
        eligible: false,
        reason: 'Market closed.',
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('#list .spark')).toHaveCount(2)
  const spark = await page.locator('#list .spark').first().elementHandle()
  await expect(page.locator('.quote .identity b')).toHaveText('NVDA')
  await page.locator('#list .identity b').last().click()
  await expect(page.locator('.quote .identity b')).toHaveText('MSFT')
  await page.clock.fastForward(65000)
  expect(await spark!.evaluate((el) => el.isConnected)).toBeTruthy()
  expect({ series, active, quotes }).toEqual({ series: 1, active: 1, quotes: 2 })
})

test('short and cover persist in Practice without spending sale proceeds', async ({ page }) => {
  await register(page, randomUUID() + '@example.com')
  await trade(page, 'Short', '10')
  const book = async () => (await page.request.get('/api/portfolio?feed=practice')).json()
  const opened = await book()
  const entry = opened.trades[0]
  expect(entry.short).toBe(true)
  expect(opened.positions[0].shares).toBe(-10)
  expect(opened.cash).toBe(10000000 + entry.price * 10)
  await page.reload()
  await expect(page.locator('.ticket')).toContainText(
    ((10000000 - entry.price * 10) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' }),
  )
  await expect(page.getByRole('button', { name: 'Cover NVDA', exact: true })).toBeVisible()
  await trade(page, 'Cover', '4')
  await trade(page, 'Cover', '6')
  const closed = await book()
  expect(closed.positions).toEqual([])
  expect(closed.cash).toBe(opened.cash - closed.trades[0].price * 6 - closed.trades[1].price * 4)
  expect((await (await page.request.get('/api/portfolio?feed=market')).json()).trades).toEqual([])
})

test('Analyze keeps Buy beside Cancel until buying power runs out and preserves Sell', async ({ page }) => {
  const time = Date.now()
  const stocks = ['NVDA', 'AAPL', 'MSFT'].map((symbol) => ({
    symbol,
    name: symbol,
    type: 'Stock',
    time,
    price: 11000,
    points: [{ time, price: 11000 }],
    previous: 10000,
    volume: 500,
  }))
  const orders = [
    { symbol: 'AAPL', side: 'Buy', shares: 3, reservedCash: 33000 },
    { symbol: 'NVDA', side: 'Sell', shares: 2, target: 15000 },
    { symbol: 'NVDA', side: 'Buy', shares: 1, reservedCash: 9000 },
    { symbol: 'NVDA', side: 'Sell', shares: 1 },
    { symbol: 'AAPL', side: 'Buy', shares: 99, reservedCash: 990000 },
  ].map((o, i) => ({
    ...o,
    id: String(i),
    created: time,
    kind: o.target ? 'price' : 'open',
    direction: 'above',
    status: i === 4 ? 'cancelled' : 'pending',
  }))
  await page.route('**/api/me', (r) =>
    r.fulfill({ json: { user: { id: 'test', name: 'Tester' }, defaultFeed: 'market' } }),
  )
  await page.route('**/api/active?*', (r) => r.fulfill({ json: stocks }))
  await page.route('**/api/performance?*', (r) => r.fulfill({ json: [] }))
  await page.route('**/api/discover?*', (r) =>
    r.fulfill({ json: { stocks: [], more: false, moreStocks: false } }),
  )
  // $420 reserved across two symbols leaves exactly one $110 share.
  let cash = 53000
  await page.route('**/api/quote?feed=market*', (r) => {
    const symbol = new URL(r.request().url()).searchParams.get('symbol')
    const stock = stocks.find((s) => s.symbol === symbol)
    return r.fulfill({ json: { ...stock, marketState: 'closed', reason: 'Market closed.', eligible: false } })
  })
  await page.route('**/api/portfolio?*', (r) =>
    r.fulfill({
      json: {
        cash,
        orders,
        positions: [{ symbol: 'NVDA', shares: 5, basis: 50000 }],
        favorites: [],
        trades: [],
      },
    }),
  )
  await page.route('**/api/orders/0/cancel?feed=market', (r) => {
    orders[0].status = 'cancelled'
    return r.fulfill({ json: { ok: true } })
  })
  await page.goto('/#analyze')
  const table = page.locator('.performance')
  const button = (name: string) => table.getByRole('button', { name, exact: true })
  const sell = button('Sell NVDA'),
    cancel = button('Cancel orders for NVDA'),
    buyPending = button('Cancel orders for AAPL')
  await expect(buyPending).toBeVisible()
  const buy = button('Buy AAPL')
  await buy.click()
  const ticket = page.getByRole('dialog')
  await expect(ticket).toContainText('$110.00')
  await expect(ticket.getByText('Review order')).toBeEnabled()
  await ticket.locator('#qty').fill('2')
  await expect(ticket.getByText('Review order')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(button('Buy MSFT')).toBeVisible()
  await cancel.hover()
  const tip = cancel.getByRole('tooltip')
  await expect(tip).toContainText('Sell · Shares 3')
  await expect(tip).toContainText('Estimated total $410.00')
  await expect(tip).toContainText('Reserved cash $90.00')
  await buyPending.focus()
  await expect(buyPending.getByRole('tooltip')).toContainText('Reserved cash $330.00')
  await page.keyboard.press('Escape')
  await expect(buyPending.getByRole('tooltip')).toHaveCount(0)
  for (const width of [1280, 800, 360, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const left = await sell.boundingBox(),
      right = await cancel.boundingBox()
    expect(left!.y).toBe(right!.y)
    expect(left!.x + left!.width).toBeLessThan(right!.x)
    expect(right!.x + right!.width).toBeLessThanOrEqual(width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  // Lower target prices remain possible even below the current quote.
  cash = 42001
  await page.reload()
  await expect(buyPending).toBeVisible()
  await expect(buy).toBeVisible()
  cash = 42000
  await page.reload()
  await expect(buyPending).toBeVisible()
  await expect(buy).toHaveCount(0)
  await expect(sell).toBeVisible()
  await expect(cancel).toBeVisible()
  await buyPending.click()
  await expect(page.locator('dialog .pending-choice')).toHaveCount(1)
  await expect(page.locator('dialog')).toContainText('Reserved cash $330.00')
  await page.getByRole('button', { name: 'Cancel order', exact: true }).click()
  await expect(button('Buy AAPL')).toBeVisible()
  await expect(buyPending).toHaveCount(0)
  await expect(cancel).toBeVisible()
})

test('Portfolio sorts, sells selected longs and resets only the active account', async ({ page }) => {
  await register(page, randomUUID() + '@example.com')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post('/api/' + path, {
      headers: { Origin: new URL(page.url()).origin },
      data,
    })
    expect(response.ok(), await response.text()).toBeTruthy()
  }
  for (const [symbol, shares] of [
    ['NVDA', 3],
    ['AAPL', 2],
    ['MSFT', 1],
  ] as const) {
    const { price } = await (
      await page.request.get('/api/quote?feed=practice&symbol=' + symbol + '&period=1D')
    ).json()
    await post('order?feed=practice', {
      symbol,
      shares,
      estimate: price,
      side: 'Buy',
      requestId: randomUUID(),
    })
  }
  await post('favorite', { symbol: 'AAPL', save: true })
  await post('reinvest?feed=market', { enabled: true })
  await page.reload()
  await button('Portfolio').click()
  const rows = page.locator('.holdings tbody tr')
  await expect(rows).toHaveCount(3)
  await button('Shares').click()
  await expect(rows.first()).toContainText('NVDA')
  await button('Shares').click()
  await expect(rows.first()).toContainText('MSFT')
  await expect(rows.first().locator('.percent')).toHaveCount(2)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByLabel('Select all holdings').check()
  await page.getByLabel('Select MSFT').uncheck()
  await button('Sell selected (2)').click()
  await button('Review sales').click()
  await expect(page.locator('dialog')).toContainText('NVDA × 3')
  await button('Confirm sales').click()
  await expect(page.locator('dialog')).toContainText('AAPL · Paper trade filled.')
  await button('Done').click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('MSFT')
  await button('My account').click()
  await button('Reset account · Practice').click()
  await button('Cancel').click()
  await button('Reset account · Practice').click()
  await button('Confirm reset').click()
  await expect(page.getByText('No open positions.')).toBeVisible()
  const portfolio = async (feed: string) => (await page.request.get('/api/portfolio?feed=' + feed)).json()
  expect(await portfolio('practice')).toMatchObject({
    cash: 10000000,
    positions: [],
    trades: [],
    favorites: ['AAPL'],
  })
  expect((await portfolio('market')).reinvest).toBe(true)
  await post('reset', { account: 'market', confirm: 'RESET' })
  expect((await portfolio('market')).reinvest).toBe(false)
})

test('Portfolio queues closed Market sales and excludes pending sells and shorts', async ({ page }) => {
  const time = Date.now()
  const positions = ['NVDA', 'AAPL', 'MSFT'].map((symbol, i) => ({
    symbol,
    shares: i === 2 ? -1 : 2,
    basis: 10000,
  }))
  await page.route('**/api/me', (r) =>
    r.fulfill({ json: { user: { id: 'test', name: 'Demo' }, defaultFeed: 'market' } }),
  )
  await page.route('**/api/portfolio?*', (r) =>
    r.fulfill({
      json: {
        cash: 100000,
        positions,
        trades: [],
        favorites: [],
        orders: [
          {
            id: 'pending',
            side: 'Sell',
            status: 'pending',
            kind: 'open',
            created: time,
            symbol: 'NVDA',
            shares: 2,
          },
        ],
      },
    }),
  )
  await page.route('**/api/quote?*', (r) =>
    r.fulfill({
      json: {
        symbol: new URL(r.request().url()).searchParams.get('symbol'),
        time,
        price: 10000,
        previous: 9900,
        points: [],
        marketState: 'closed',
        eligible: false,
      },
    }),
  )
  const orders: unknown[] = []
  await page.route('**/api/orders?feed=market', (r) => {
    orders.push(r.request().postDataJSON())
    return r.fulfill({ json: { status: 'pending' } })
  })
  await page.goto('/#portfolio')
  await expect(page.getByLabel('Select NVDA')).toBeDisabled()
  await expect(page.getByLabel('Select MSFT')).toBeDisabled()
  await page.getByLabel('Select all holdings').check()
  await page.getByText('Sell selected (1)').click()
  await page.getByText('Review sales').click()
  await expect(page.locator('dialog')).toContainText('Queued for the next market session')
  await page.getByText('Confirm sales').click()
  await expect(page.locator('dialog')).toContainText('AAPL · Queued order')
  expect(orders).toEqual([
    expect.objectContaining({ symbol: 'AAPL', side: 'Sell', shares: 2, condition: { kind: 'open' } }),
  ])
})

test('GoSmart batch sells in sequence using the latest version and CAD proceeds', async ({ page }) => {
  const time = Date.now()
  const holdings = [
    { symbol: 'AAPL', shares: 2, basis: 20000 },
    { symbol: 'RY.TO', shares: 1, basis: 9000 },
  ]
  let version = 5,
    requestId = ''
  await page.route('**/api/me', (r) =>
    r.fulfill({ json: { user: { id: 'test', name: 'Demo' }, hasCad: true, defaultFeed: 'market' } }),
  )
  await page.route('**/api/cad/ledger', (r) =>
    r.fulfill({
      json: {
        account: {
          version,
          holdings,
          favorites: [],
          cash: 9000000,
          fees: 0,
          history: requestId
            ? [
                {
                  requestId,
                  id: version,
                  symbol: 'AAPL',
                  quantity: -2,
                  price: 10000,
                  settled: 27540,
                  quoteTime: time,
                  created: time,
                  fee: 460,
                },
              ]
            : [],
        },
      },
    }),
  )
  await page.route('**/api/series?*', (r) => r.fulfill({ json: {} }))
  await page.route('**/api/cad/quote?*', (r) => {
    const symbol = new URL(r.request().url()).searchParams.get('symbol')
    return r.fulfill({
      json: {
        symbol,
        time,
        eligible: true,
        price: 10000,
        previous: 9900,
        points: [],
        ...(symbol === 'AAPL'
          ? { currency: 'USD', fx: { rate: 14000, previous: 13900 } }
          : { currency: 'CAD' }),
      },
    })
  })
  const sent: unknown[] = []
  await page.route('**/api/cad/trade', (r) => {
    const order = r.request().postDataJSON()
    sent.push(order)
    requestId = order.requestId
    version++
    holdings.shift()
    return r.fulfill({ json: { ok: true } })
  })
  await page.goto('/#cad/portfolio')
  await page.getByLabel('Select all holdings').check()
  await page.getByText('Sell selected (2)').click()
  await page.getByText('Review sales').click()
  await expect(page.locator('dialog')).toContainText('C$375.40')
  await page.getByText('Confirm sales').click()
  await page.getByText('Done', { exact: true }).click()
  expect(sent).toEqual([
    expect.objectContaining({ symbol: 'AAPL', quantity: -2, rate: 14000, version: 5 }),
    expect.objectContaining({ symbol: 'RY.TO', quantity: -1, version: 6 }),
  ])
})

test('US Market supports both sides of one stock on mobile and keeps Sell and Cover separate', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const base = await (await page.request.get('/api/quote?feed=practice&symbol=NVDA')).json()
  const positions = [{ symbol: 'NVDA', shares: 10, basis: 100000 }]
  await page.route('**/api/me', (r) =>
    r.fulfill({ json: { user: { id: 'user', name: 'Test' }, defaultFeed: 'market' } }),
  )
  await page.route('**/api/active?feed=market', (r) => r.fulfill({ json: [] }))
  await page.route('**/api/portfolio?feed=market', (r) =>
    r.fulfill({ json: { cash: 10000000, positions, trades: [], favorites: [], orders: [] } }),
  )
  await page.route('**/api/quote?feed=market*', (r) =>
    r.fulfill({ json: { ...base, marketState: 'open', price: 10000, reason: '', eligible: true } }),
  )
  const sent: unknown[] = []
  await page.route('**/api/order?feed=market', (r) => {
    const order = r.request().postDataJSON()
    sent.push(order)
    positions.unshift({ symbol: 'NVDA', shares: -4, basis: 40000 })
    return r.fulfill({ json: { ...order, price: 10000 } })
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Short').click()
  await page.locator('#qty').fill('4')
  await button('Review order').click()
  await button('Confirm paper short').click()
  await expect(page.locator('.position-split')).toContainText('Long 10 · Short 4 · Net shares 6')
  expect(sent).toEqual([expect.objectContaining({ side: 'Sell', short: true, shares: 4 })])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await button('Portfolio').click()
  await expect(page.locator('.holdings tbody tr')).toHaveCount(2)
  await page.getByLabel('Select all holdings').check()
  await expect(button('Sell selected (1)')).toBeEnabled()
  for (const [action, count] of [
    ['Sell', '10'],
    ['Cover', '4'],
  ] as const) {
    await button(action + ' NVDA').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: action, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await dialog.getByText('Max', { exact: true }).click()
    await expect(dialog.locator('#qty')).toHaveValue(count)
    await page.keyboard.press('Escape')
  }
})
