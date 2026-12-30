import { resetAccount } from '../worker/reset'
import { maxUsdShares, settleUsd } from '../cad'
import { sessionRates, priorRate } from '../worker/fx'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { Hono } from 'hono'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import type { Env } from '../worker/auth'
import { cadRoutes } from '../worker/cad'
import type { Quote } from '../shared'
test('CAD ledger charges a fee once per fill, protects balances, ownership and concurrent reviews', async (t) => {
  const proxy = await getPlatformProxy<Env>({ persist: false })
  t.after(() => proxy.dispose())
  const db = proxy.env.DB
  for (const f of readdirSync('migrations')
    .filter((n) => n.endsWith('.sql'))
    .sort())
    await db.batch(unstable_splitSqlQuery(readFileSync('migrations/' + f, 'utf8')).map((q) => db.prepare(q)))
  for (const u of ['a', 'b'])
    await db
      .prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,0,0)')
      .bind(u, u, u)
      .run()
  let eligible = true
  const app = new Hono<{ Bindings: Env; Variables: { owner: string } }>()
  app.use('*', async (c, next) => {
    c.set('owner', c.req.header('who')!)
    await next()
  })
  app.route(
    '/cad',
    cadRoutes(
      async (symbol) =>
        ({
          symbol,
          eligible,
          ...(symbol === 'AAPL'
            ? { exchange: 'NMS', currency: 'USD', fx: { rate: 14000, date: '2026-12-24', previous: 13900 } }
            : { exchange: 'TOR', currency: 'CAD' }),
          price: 10000,
          time: Date.now(),
        }) as Quote,
    ),
  )
  async function req(path = '', body?: unknown, who = 'a') {
    return app.request(
      '/cad' + path,
      { headers: { who }, method: body ? 'POST' : 'GET', body: JSON.stringify(body) },
      proxy.env,
    )
  }
  const state = async (who = 'a') => ((await (await req('/ledger', undefined, who)).json()) as any).account
  const order = {
    quantity: 10,
    symbol: 'RY.TO',
    price: 10000,
    version: 0,
    requestId: crypto.randomUUID(),
  }
  assert.equal((await req('/trade', order)).status, 409)
  await req('/open', {})
  assert.equal((await state()).cash, 10000000)
  assert.equal(await state('b'), null)
  await db.prepare("INSERT INTO favorites(owner,symbol) VALUES('a','AAPL')").run()
  await req('/favorite', { symbol: 'AAPL', save: true })
  await req('/favorite', { symbol: 'ANTH.NE', save: true })
  assert.deepEqual((await state()).favorites, ['ANTH.NE', 'AAPL'])
  await req('/favorite', { symbol: 'AAPL', save: false })
  assert.deepEqual((await state()).favorites, ['ANTH.NE'])
  assert.ok(await db.prepare("SELECT 1 FROM favorites WHERE owner='a' AND symbol='AAPL'").first())
  eligible = false
  assert.equal((await req('/trade', order)).status, 409)
  eligible = true
  for (const quantity of [-1, 1001]) assert.equal((await req('/trade', { ...order, quantity })).status, 409)
  const results = await Promise.all(
    [order, { ...order, requestId: crypto.randomUUID() }].map((o) => req('/trade', o)),
  )
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  await req('/trade', order)
  await req('/open', {})
  const oldClient = (await (await req('/portfolio')).json()) as any
  assert.equal(oldClient.trades[0].side, 'Buy')
  assert.equal(oldClient.trades[0].settled, 100000)
  assert.deepEqual(oldClient.positions, [{ symbol: 'RY.TO', basis: 100000, shares: 10 }])
  assert.equal((await req('/portfolio', undefined, 'b')).status, 409)
  const bought = await state()
  assert.equal(bought.cash, 9900000)
  assert.equal(bought.history.length, 1)
  assert.equal(
    (
      await req('/trade', {
        ...order,
        quantity: -10,
        version: bought.version,
        requestId: crypto.randomUUID(),
      })
    ).status,
    200,
  )
  const final = await state()
  assert.equal(final.fees, 0)
  assert.equal(final.cash, 10000000)
  assert.equal(final.holdings.length, 0)
  assert.equal(await state('b'), null)

  const us = { ...order, symbol: 'AAPL', version: final.version, requestId: crypto.randomUUID(), rate: 14000 }
  for (const rate of [undefined, 13999]) assert.equal((await req('/trade', { ...us, rate })).status, 409)
  assert.equal((await req('/trade', us)).status, 200)
  assert.equal((await req('/trade', us)).status, 200)
  const usdBought = await state()
  assert.equal(usdBought.cash, 10000000 - 140000 - 2300)
  assert.equal(usdBought.fees, 2300)
  assert.equal(
    (
      await req('/trade', {
        ...us,
        quantity: -10,
        requestId: crypto.randomUUID(),
        version: usdBought.version,
      })
    ).status,
    200,
  )
  const sold = await state()
  assert.equal(sold.cash, 10000000 - 4600)
  assert.equal(sold.fees, 4600)
  assert.equal(sold.holdings.length, 0)
  await resetAccount(db, 'b', 'cad')
  await resetAccount(db, 'a', 'market')
  assert.deepEqual(await state(), sold)
  await resetAccount(db, 'a', 'cad')
  assert.deepEqual(await state(), {
    cash: 10000000,
    fees: 0,
    holdings: [],
    history: [],
    version: 0,
    favorites: ['ANTH.NE'],
  })
})

test('M33 USD spread tiers, bounds and cent rounding', () => {
  for (const [amount, points] of [
    [2499999, 230],
    [2500000, 160],
    [5999999, 160],
    [6000000, 145],
  ])
    assert.equal(settleUsd(amount, 13700, false).points, points)
  assert.deepEqual(settleUsd(101, 13500, true), { principal: 136, fee: 2, points: 230, total: 134 })
  assert.throws(() => settleUsd(1, 4999, false))
  assert.throws(() => settleUsd(10000000001, 13000, false))
})

test('FX uses completed days and skips US holidays for the previous session', () => {
  const rates = new Map(
    [
      ['2026-12-23', 13500],
      ['2026-12-24', 13600],
      ['2026-12-28', 13700],
    ].map(([date, rate]) => [Date.parse(String(date)), Number(rate)] as const),
  )
  assert.deepEqual(sessionRates(rates, Date.parse('2026-12-28T15:00Z')), {
    rate: 13600,
    date: '2026-12-24',
    previous: 13500,
  })
  assert.equal(priorRate(rates, Date.parse('2027-01-05')), null)
  assert.throws(() => sessionRates(new Map(), Date.now()))
})

test('CAD basis, partial disposal, realized returns and session changes use actual cash', async () => {
  const { cadLedger, cadDayChange, cadStart } = await import('../cad')
  const time = Date.parse('2026-12-24T15:00Z')
  const base = {
    id: 1,
    symbol: 'AAPL',
    quantity: 10,
    price: 10000,
    cash: cadStart - 142300,
    created: time,
    quoteTime: time,
    fee: 2300,
    requestId: 'a',
  }
  const sale = {
    ...base,
    id: 2,
    quantity: -4,
    cash: base.cash + 60000,
    created: time + 86400000,
    quoteTime: time + 86400000,
  }
  const b = cadLedger([base, sale], [])
  assert.deepEqual(b.holdings, [{ symbol: 'AAPL', shares: 6, basis: 85380 }])
  assert.equal(b.history[0].realized, 3080)
  const prices = new Map([
    [
      'AAPL',
      {
        symbol: 'AAPL',
        time: sale.quoteTime,
        previous: 10000,
        fx: { previous: 14000, rate: 15000 },
      } as Quote,
    ],
  ])
  assert.equal(cadDayChange(b, prices, b.cash + 90000), 10000)
  const closed = cadLedger([base, { ...sale, quantity: -10, cash: base.cash + 150000 }], [])
  assert.deepEqual(closed.holdings, [])
  assert.equal(cadDayChange(closed, prices, closed.cash), 10000)
  assert.equal(
    cadLedger(
      Array.from({ length: 60 }, (_, i) => ({ ...base, id: i + 1, cash: cadStart - 142300 * (i + 1) })),
      [],
    ).history.length,
    60,
  )
})

test('GoSmart Max checks both FX thresholds, cent rounding and the share cap', () => {
  for (const rate of [14000, 13753]) {
    for (const price of [100, 9999, 10000]) {
      for (const target of [2_500_000, 6_000_000]) {
        const count = Math.ceil(target / price)
        const cash = settleUsd(count * price, rate, false).total
        assert.equal(maxUsdShares(cash, price, rate), count)
        let expected = count - 1
        while (settleUsd(expected * price, rate, false).total >= cash) expected--
        assert.equal(maxUsdShares(cash - 1, price, rate), expected)
      }
    }
  }
  assert.equal(maxUsdShares(10_000_000, 1, 14000), 1_000_000)
  assert.equal(maxUsdShares(10_000_000, 10000, 0), 0)
})
