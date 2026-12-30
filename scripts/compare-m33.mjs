// Run after a local Worker dry run with --outdir .wrangler/compare.
// Neither Worker has a production binding. All external prices are fixtures.
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare'
import { unstable_splitSqlQuery } from 'wrangler'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const reference = (file) =>
  execFileSync('git', ['show', '06a15abd7c23d12d47d361dac586932635a32d1c:recovery/m33/' + file], {
    maxBuffer: 3e6,
    encoding: 'utf8',
  })
const now = Math.floor(Date.now() / 1000) * 1000,
  day = 86400000
const bell = Date.UTC(2026, 5, 22, 15, 0)
let seconds = now / 1000
const pendingId = randomUUID(),
  fundId = randomUUID()
const origin = 'http://localhost:3100'
let closed = false
function provider(req) {
  const sec = seconds
  const url = new URL(req.url)
  if (url.hostname === 'www.bankofcanada.ca')
    return Response.json({
      observations: Array.from({ length: 14 }, (_, i) =>
        new Date(now - (i + 1) * 86400000).toISOString().slice(0, 10),
      ).map((d) => ({ d, FXUSDCAD: { v: '1.4000' } })),
    })
  if (url.pathname.includes('/chart/')) {
    const symbol = url.pathname.split('/').pop(),
      canadian = symbol.endsWith('.TO')
    return Response.json({
      chart: {
        result: [
          {
            meta: {
              symbol,
              exchangeName: canadian ? 'TOR' : 'NMS',
              shortName: symbol,
              currency: canadian ? 'CAD' : 'USD',
              instrumentType: symbol === 'BND' ? 'ETF' : 'EQUITY',
              regularMarketPrice: 100,
              regularMarketTime: sec - 8,
              chartPreviousClose: 98,
              regularMarketVolume: 8000,
              currentTradingPeriod: { regular: { start: sec - 12600, end: sec + (closed ? -60 : 10800) } },
            },
            ...(symbol === 'BND'
              ? { events: { dividends: { sample: { date: sec - 8 * 86400, amount: 1.5 } } } }
              : {}),
            timestamp: [symbol === 'BND' ? sec - 8 * 86400 : sec - 600, sec - 8],
            indicators: { quote: [{ close: [99, 100] }] },
          },
        ],
      },
    })
  }
  return new Response('No fixture', { status: 503 })
}
const migrationFiles = readdirSync('migrations')
  .filter((n) => n.endsWith('.sql'))
  .sort()
const orderId = randomUUID(),
  saleId = randomUUID(),
  cadId = randomUUID(),
  usId = randomUUID(),
  sellId = randomUUID()
const replayId = randomUUID(),
  historyId = randomUUID()
const extraIds = Array.from({ length: 60 }, () => randomUUID())
const snapshots = new Map()
const queued = [randomUUID(), randomUUID(), randomUUID()]
async function inspect(mf, cookie, archived) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  try {
    for (const width of [1440, 360]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      const errors = []
      page.on('pageerror', (err) => errors.push(err.message))
      await page.route('**/*', async (route) => {
        const req = route.request()
        const url = new URL(req.url())
        if (url.origin !== origin) return route.abort()
        if (url.pathname.startsWith('/api/')) {
          if (url.pathname === '/api/cad/active')
            return route.fulfill({
              json: [
                {
                  symbol: 'RY.TO',
                  name: 'Royal Bank',
                  volume: 50000,
                  time: now,
                  price: 10000,
                  previous: 9800,
                  type: 'Stock',
                },
              ],
            })
          if (url.pathname === '/api/cad/discover')
            return route.fulfill({ json: { stocks: [], more: false, next: null } })
          if (url.pathname === '/api/series' && url.searchParams.get('account') === 'cad') {
            return route.fulfill({
              json: Object.fromEntries(
                url.searchParams
                  .get('symbols')
                  .split(',')
                  .map((id) => [
                    id,
                    [
                      { time: now - 600000, price: 9900 },
                      { time: now - 60000, price: 10000 },
                    ],
                  ]),
              ),
            })
          }
          const response = await mf.dispatchFetch(req.url(), {
            method: req.method(),
            headers: { cookie, origin, 'content-type': 'application/json' },
            body: req.postData() ?? undefined,
          })
          return route.fulfill({ status: response.status, json: await response.json() })
        }
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
        if (!/^(index\.html|apex\.svg|assets\/[\w.-]+)$/.test(file)) return route.abort()
        if (archived && /\.(js|css|html)$/.test(file))
          return route.fulfill({
            contentType: file.endsWith('.js')
              ? 'text/javascript'
              : file.endsWith('.css')
                ? 'text/css'
                : 'text/html',
            body: reference(file),
          })
        return route.fulfill({ path: 'dist/' + file })
      })
      for (const account of ['practice', 'cad']) {
        await page.goto(origin + '/?view=' + account + (account === 'cad' ? '#cad' : ''))
        // The row mounts before the signed-in wallet and position marks resolve.
        // Wait for a dollar amount on both clients, then compare the entire label.
        await page
          .locator('.totalRow')
          .filter({ hasText: /\$[\d,]+\.\d{2}/ })
          .first()
          .waitFor({ state: 'attached', timeout: 8000 })
        await page.locator('.chart').first().waitFor({ state: 'attached', timeout: 8000 })
        const screen = async () =>
          page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth > innerWidth,
            search: document.querySelector('header input')?.placeholder,
            ranges: [...document.querySelectorAll('button')]
              .filter((el) => /^(1D|1W|1M|3M|1Y|5Y|All)$/.test(el.textContent))
              .map((el) => el.textContent),
            sort: [...document.querySelectorAll('.list option')].map((el) => el.value),
            amount: document.querySelector('.totalRow')?.textContent,
          }))
        const stock = await screen()
        if (width === 360) {
          await page.locator('.tradeJump').click({ timeout: 8000 })
          await page.locator('#jump').click({ timeout: 8000 })
        }
        await page
          .locator('.totalRow')
          .first()
          .evaluate((el) => el.click())
        await page.locator('.totalChart,.equity').first().waitFor({ state: 'attached', timeout: 8000 })
        const total = await screen()
        const snapshot = { stock, totalRanges: total.ranges }
        if (account === 'cad') {
          await page.waitForFunction(
            () =>
              document.querySelectorAll('.recent tbody tr').length === 3 &&
              [...document.querySelectorAll('.recent tbody tr td:nth-child(4)')].every((td) =>
                td.textContent.includes('%'),
              ),
            undefined,
            { timeout: 8000 },
          )
          snapshot.recent = await page
            .locator('.recent tbody tr')
            .evaluateAll((rows) =>
              rows.map((row) => [...row.cells].slice(1, 5).map((td) => td.textContent.trim())),
            )
          snapshot.holdings = await page
            .locator('.holdings tbody tr')
            .evaluateAll((rows) =>
              rows.map((row) => [...row.cells].slice(0, 6).map((td) => td.textContent.trim())).sort(),
            )
        }
        const id = account + ' ' + width
        assert.equal(stock.search, 'Search symbol or company')
        if (archived) snapshots.set(id, snapshot)
        else {
          assert.deepEqual(snapshot, snapshots.get(id))
          console.log(id + ' stock and Total controls and balance match')
        }
        assert.equal(stock.overflow || total.overflow, false)
        const nav = (name) =>
          page.locator('nav button').filter({ hasText: name }).first().click({ timeout: 8000 })
        if (account === 'cad') {
          await page.getByRole('button', { name: 'My account', exact: true }).click({ timeout: 8000 })
          for (const name of ['US Market', 'RBC GoSmart']) {
            await page.locator('dialog button').filter({ hasText: name }).first().waitFor({ timeout: 8000 })
          }
          await page.keyboard.press('Escape')
          for (const [label, symbol] of [
            ['US · USD + FX', 'AAPL'],
            ['Canada · CAD', 'RY.TO'],
          ]) {
            await page.getByRole('button', { name: label, exact: true }).click({ timeout: 8000 })
            await page.locator('.ticket').filter({ hasText: symbol }).first().waitFor({ timeout: 8000 })
            assert.equal((await screen()).overflow, false)
          }
        }
        await nav('Portfolio')
        await page.locator('.totalChart,.equity').first().waitFor({ state: 'attached', timeout: 8000 })
        await page
          .getByRole('button', { name: account === 'cad' ? 'Sell RY.TO' : 'Sell AAPL', exact: true })
          .first()
          .waitFor({ state: 'attached', timeout: 8000 })
        await nav('Rankings')
        await page
          .getByText(account === 'cad' ? 'Private CAD account' : 'Market performance', { exact: true })
          .first()
          .waitFor({ state: 'attached', timeout: 8000 })
      }
      await page.evaluate(() => localStorage.clear())
      await page.goto(origin + '/?view=playback#replay')
      const resume = () => page.locator('.replay-saved button').first().click({ timeout: 8000 })
      await resume()
      const progress = page.locator('.replay progress')
      const initial = Number(await progress.getAttribute('value', { timeout: 8000 }))
      const control = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 8000 })
      await control('Next day')
      assert.equal(Number(await progress.getAttribute('value')), initial + 1)
      await control('5×')
      await control('Play')
      await page.waitForFunction(
        (start) => document.querySelector('.replay progress')?.value > start + 1,
        initial,
        { timeout: 8000 },
      )
      await control('Pause')
      const paused = await progress.getAttribute('value')
      await control('Replays')
      await resume()
      assert.equal(await progress.getAttribute('value'), paused)
      console.log('Replay step, play, pause and resume passed at ' + width)
      assert.deepEqual(errors, [])
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
async function run(script, archived = false) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      // The test-only entry point can call the real scheduled handler at a
      // fixed market-open instant without exposing a route in either build.
      modules: [
        {
          type: 'ESModule',
          path: 'fixture.mjs',
          contents: `
          import app from './app.mjs'
          Date.now=()=>${now}
          export default {async fetch(request,env,ctx){
            if(new URL(request.url).pathname!=='/tick')return app.fetch(request,env,ctx)
            Date.now=()=>${bell}
            try {await app.scheduled({},env,ctx);return new Response('ok')}
            finally{Date.now=()=>${now}}
          }}`,
        },
        { type: 'ESModule', path: 'app.mjs', contents: script },
      ],
      compatibilityDate: '2026-04-01',
      compatibilityFlags: ['nodejs_compat'],
      d1Databases: ['DB'],
      bindings: { DEFAULT_FEED: 'practice', BETTER_AUTH_SECRET: randomUUID() },
      outboundService: provider,
    }),
  )
  try {
    seconds = now / 1000
    const db = await mf.getD1Database('DB')
    for (const file of migrationFiles)
      await db.batch(
        unstable_splitSqlQuery(readFileSync('migrations/' + file, 'utf8')).map((q) => db.prepare(q)),
      )
    const results = []
    let cookie = ''
    async function check(path, body, status = 200) {
      const r = await mf.dispatchFetch(origin + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { origin, cookie, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })
      const data = await r.json()
      assert.equal(r.status, status, path + ' ' + JSON.stringify(data).slice(0, 120))
      if (path.startsWith('auth/')) cookie = r.headers.get('set-cookie').split(';')[0]
      else results.push({ path, data })
      return data
    }
    closed = false
    await check('me')
    await check('cad/portfolio', undefined, 401)
    await check('portfolio', undefined, 401)
    await check('search?feed=practice&q=Apple')
    await check('active?feed=practice')
    for (const period of ['1D', '1W', '1M', '3M', '1Y', '5Y', 'All'])
      await check('quote?feed=practice&symbol=AAPL&period=' + period)
    for (const span of ['day', 'week', 'month', 'year', 'daily'])
      await check('series?account=practice&symbols=AAPL,VT&span=' + span)
    await check('auth/sign-up/email', {
      email: 'fixture@example.com',
      password: randomUUID(),
      name: 'Fixture',
    })
    const { price } = await check('quote?feed=practice&symbol=AAPL')
    const order = { symbol: 'AAPL', estimate: price, side: 'Buy', shares: 10, requestId: orderId }
    await check('order?feed=practice', order, 201)
    await check('order?feed=practice', order)
    await check('order?feed=practice', { ...order, requestId: saleId, side: 'Sell', shares: 3 }, 201)
    await check('portfolio?feed=practice')
    await check('portfolio?feed=market')
    await check('replays')
    const bars = [
      { time: Date.UTC(2025, 0, 2), price: 9000, benchmark: 10000 },
      { time: Date.UTC(2025, 0, 3), price: 10000, benchmark: 11000 },
    ]
    await db
      .prepare(
        "INSERT INTO replay_sessions(id,owner,symbol,start,created,bars) SELECT ?,id,'AAPL','2025-01-02',?,? FROM user",
      )
      .bind(replayId, now, JSON.stringify(bars))
      .run()
    const replay = 'replays/' + replayId
    await check(replay)
    await check(replay, { cursor: 0, order: { side: 'Buy', shares: 10, requestId: orderId } }, 201)
    await check(replay, { cursor: 1 })
    await check(replay, { cursor: 1, order: { side: 'Sell', shares: 4, requestId: saleId } }, 201)
    await check(replay, { cursor: 0, order: { side: 'Sell', shares: 1, requestId: cadId } }, 409)
    await check('rankings')
    await check('profile', { language: 'zh-CN', name: 'Private', published: false })
    await check('profile', { language: 'en', name: 'Public', published: true }, 400)
    await check('order?feed=market', { ...order, estimate: 10000 }, 201)
    await check('order?feed=market', { ...order, estimate: 10000, requestId: saleId, side: 'Sell' }, 201)
    await check('profile', {
      language: 'en',
      name: 'Fixture',
      published: true,
      shareHistory: true,
      shareResults: true,
      shareValue: true,
    })
    // Normalize only randomly generated public identifiers across the fixtures.
    const [published] = await check('rankings')
    assert.ok(published.historyKey)
    await db
      .prepare('UPDATE profile_settings SET historyKey=? WHERE historyKey=?')
      .bind(historyId, published.historyKey)
      .run()
    published.historyKey = historyId
    const link = 'rankings/' + historyId + '/trades'
    const history = await check(link)
    assert.equal(history.trades.length, 2)
    assert.equal(history.trades[0].realized, 0)
    assert.ok(history.trades.every((t) => !('shares' in t)))
    await check('profile', { language: 'en', name: 'Fixture', published: false })
    assert.equal((await check(link)).trades.length, 0)
    await check('rankings')
    await check('reinvest?feed=practice', { enabled: true }, 400)
    await check('reinvest?feed=market', { enabled: true })
    closed = true
    const conditions = [
      { kind: 'open' },
      { kind: 'price', target: 9000, direction: 'below' },
      { kind: 'percent', base: 10000, bps: 500, reference: 'last', direction: 'below' },
    ]
    for (const [i, condition] of conditions.entries()) {
      const request = { id: queued[i], symbol: 'AAPL', side: 'Buy', shares: 2, condition }
      await check('orders', request, 201)
      await check('orders', request)
      await check('orders/' + request.id + '/cancel', {})
    }
    closed = false
    await check('cad/portfolio', undefined, 409)
    await check('cad/open', {})
    await check('cad/open', {})
    const session = await check('me')
    assert.equal(session.hasCad, true)
    session.user.id = 'fixture'
    await check('cad/favorite', { symbol: 'AAPL', save: true })
    await check('cad/favorite', { symbol: 'RY.TO', save: true })
    await check('cad/quote?symbol=AAPL')
    await check('cad/quote?symbol=RY.TO')
    const buy = { symbol: 'RY.TO', price: 10000, version: 0, quantity: 10, requestId: cadId }
    await check('cad/trade', buy)
    await check('cad/trade', buy)
    const us = { ...buy, symbol: 'AAPL', rate: 14000, requestId: usId, quantity: 250 }
    await check('cad/trade', us, 409)
    await check('cad/trade', { ...us, version: 1 })
    await check('cad/portfolio')
    const sell = { ...us, version: 2, quantity: -100, requestId: sellId }
    closed = true
    await check('cad/trade', sell, 409)
    closed = false
    await check('cad/trade', sell)
    await check('cad/portfolio')
    await check('portfolio?feed=market')
    if (process.argv.includes('--browser')) {
      const extended = Array.from({ length: 150 }, (_, i) => ({
        time: bars[0].time + day * i,
        price: 9000 + i,
        benchmark: 10000 + i,
      }))
      await db
        .prepare('UPDATE replay_sessions SET bars=? WHERE id=?')
        .bind(JSON.stringify(extended), replayId)
        .run()
      await inspect(mf, cookie, archived)
    }
    closed = true
    await check(
      'orders',
      { id: pendingId, symbol: 'AAPL', side: 'Buy', shares: 3, condition: { kind: 'open' } },
      201,
    )
    closed = false
    await db
      .prepare('UPDATE market_orders SET created=? WHERE id=?')
      .bind(bell - day, pendingId)
      .run()
    await db
      .prepare('UPDATE income_start SET started=?')
      .bind(bell - 30 * day)
      .run()
    await db
      .prepare(
        "INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created) SELECT id,'market',?,'BND','Buy',100,10000,?,? FROM user",
      )
      .bind(fundId, bell - 10 * day, bell - 10 * day)
      .run()
    seconds = bell / 1000
    for (let round = 0; round < 2; round++) {
      const response = await mf.dispatchFetch(origin + '/tick')
      assert.equal(await response.text(), 'ok')
      const state = await check('portfolio?feed=market')
      assert.equal(state.orders.find((o) => o.id === pendingId).status, 'filled')
      assert.equal(state.trades.filter((t) => t.requestId === 'order-' + pendingId).length, 1)
      assert.equal(state.income.length, 1)
      assert.equal(state.income[0].amount, 15000)
      assert.equal(state.income[0].reinvested, 10000)
    }
    seconds = now / 1000
    for (const [index, id] of extraIds.entries()) {
      await check('cad/trade', { ...buy, quantity: index % 2 ? -1 : 1, version: index + 3, requestId: id })
    }
    const long = await check('cad/portfolio')
    assert.equal(long.trades.length, 63)
    assert.equal(long.cash, 7737000)
    const summary = await check('cad')
    assert.equal(summary.account.history.length, 50)
    assert.equal(summary.account.fees, 63000)
    assert.equal(summary.account.cash, long.cash)
    assert.ok(summary.account.history.every((t) => !('requestId' in t)))
    const ownerCookie = cookie
    await check('profile', {
      language: 'en',
      name: 'Fixture',
      published: true,
      shareValue: true,
      shareHistory: true,
      shareResults: false,
    })
    await db
      .prepare('UPDATE profile_settings SET historyKey=? WHERE publicName=?')
      .bind(historyId, 'Fixture')
      .run()
    const other = await mf.dispatchFetch(origin + '/api/auth/sign-up/email', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'second@example.com', password: randomUUID(), name: 'Second' }),
    })
    assert.equal(other.status, 200)
    cookie = other.headers.get('set-cookie').split(';')[0]
    const viewerCookie = cookie
    const redacted = await check(link)
    assert.ok(redacted.trades.length > 0)
    assert.ok(redacted.trades.every((t) => !('realized' in t) && !('shares' in t)))
    cookie = ownerCookie
    await check('profile', { language: 'en', name: 'Fixture', published: false })
    cookie = viewerCookie
    assert.equal((await check(link)).trades.length, 0)
    assert.equal((await check('cad')).account, null)
    await check('cad/portfolio', undefined, 409)
    assert.equal((await check('portfolio?feed=practice')).trades.length, 0)
    assert.equal((await check('portfolio?feed=market')).trades.length, 0)
    await check('replays/' + replayId, undefined, 404)
    if (!archived) {
      // Short sales are new. Test on the second disposable account outside the M33 baseline.
      const baseline = results.slice()
      const path = 'order?feed=market'
      const short = {
        side: 'Sell',
        short: true,
        shares: 500,
        estimate: 10000,
        symbol: 'AAPL',
        requestId: randomUUID(),
      }
      closed = true
      await check(path, short, 409)
      closed = false
      const opened = await check(path, short, 201)
      assert.deepEqual(await check(path, short), opened)
      await check(path, { ...short, short: false }, 409)
      const portfolio = await check('portfolio?feed=market')
      assert.equal(portfolio.cash, 15000000)
      assert.deepEqual(portfolio.positions, [{ symbol: 'AAPL', shares: -500, basis: 5000000 }])
      closed = true
      const queue = {
        symbol: 'MSFT',
        side: 'Buy',
        id: randomUUID(),
        condition: { kind: 'open' },
        shares: 501,
      }
      await check('orders', queue, 409)
      await check('orders', { ...queue, shares: 500 }, 201)
      closed = false
      await check(path, { ...short, symbol: 'TSLA', shares: 1, requestId: randomUUID() }, 409)
      await check(path, { ...short, side: 'Buy', requestId: randomUUID() }, 201)
      const final = await check('portfolio?feed=market')
      assert.equal(final.cash, 10000000)
      assert.equal(final.positions.length, 0)
      assert.equal(final.orders[0].reservedCash, 5000000)
      console.log('Market short, retry, closed session, queue and cover checks passed')
      return baseline
    }
    return results
  } finally {
    await mf.dispose()
  }
}
const expected = await run(reference('worker.mjs'), true)
const actual = await run(readFileSync('.wrangler/compare/index.js', 'utf8'))
for (const [i, entry] of expected.entries()) {
  try {
    assert.deepEqual(actual[i], entry)
  } catch (err) {
    console.error(entry.path, err.message.slice(0, 400))
    process.exitCode = 1
  }
}
if (!process.exitCode) console.log(expected.length + ' responses match M33')
