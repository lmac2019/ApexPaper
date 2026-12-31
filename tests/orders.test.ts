import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { Hono } from 'hono'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import type { Env } from '../worker/auth'
import { orders, listOrders, processMarketOrders, regularWindow } from '../worker/orders'
import {
  buyingPower,
  triggerPrice,
  type Feed,
  type MarketOrder,
  type OrderCondition,
  type Side,
} from '../shared'

test('automatic orders use inclusive directional cents and Eastern trading hours', () => {
  const rule = { kind: 'percent', base: 10001, bps: 500, reference: 'last' } as const
  assert.equal(triggerPrice({ ...rule, direction: 'above' }), 10502)
  assert.equal(triggerPrice({ ...rule, direction: 'below' }), 9500)
  for (const value of ['2026-01-06T14:30Z', '2026-06-22T13:30Z', '2026-06-22T19:59Z'])
    assert(regularWindow(Date.parse(value)))
  for (const value of ['2026-01-06T14:29Z', '2026-06-22T20:00Z', '2026-06-21T16:00Z'])
    assert(!regularWindow(Date.parse(value)))
})

async function setupOrders(t: TestContext) {
  const proxy = await getPlatformProxy<Env>({ persist: false })
  t.after(() => proxy.dispose())
  const db = proxy.env.DB
  for (const file of readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const sql = unstable_splitSqlQuery(readFileSync('migrations/' + file, 'utf8'))
    await db.batch(sql.map((q) => db.prepare(q)))
  }
  for (const user of ['a', 'b'])
    await db
      .prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,0,0)')
      .bind(user, user, user + '@example.com')
      .run()
  const app = new Hono<{ Bindings: Env; Variables: { owner: string; feed: Feed } }>()
  app.use('*', async (c, next) => {
    c.set('owner', c.req.header('user') || 'a')
    c.set('feed', c.req.query('feed') === 'practice' ? 'practice' : 'market')
    return next()
  })
  app.route('/orders', orders)
  const post = (path: string, data: unknown, user = 'a') =>
    app.request(
      '/orders' + path,
      { method: 'POST', headers: { user, 'content-type': 'application/json' }, body: JSON.stringify(data) },
      proxy.env,
    )
  return { db, post }
}

test('pending buys reserve cash across symbols and protect other orders during a price gap', async (t) => {
  const { db, post } = await setupOrders(t)
  const start = Date.parse('2026-06-22T13:30:00Z')
  let now = start - 60000
  t.mock.method(Date, 'now', () => now)
  const realFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init: RequestInit) => {
    if (!String(input).startsWith('https://query1.finance.yahoo.com/')) return realFetch(input, init)
    const symbol = new URL(String(input)).pathname.split('/').at(-1)!
    const price = now < start ? 100 : symbol === 'AAPL' ? 101 : 99
    const stamp = now < start ? start / 1000 - 86400 : now / 1000 - 1
    return Response.json({
      chart: {
        result: [
          {
            meta: {
              symbol,
              regularMarketPrice: price,
              regularMarketTime: stamp,
              chartPreviousClose: 100,
              instrumentType: 'EQUITY',
              exchangeName: 'NMS',
              currency: 'USD',
              currentTradingPeriod: { regular: { start: start / 1000, end: start / 1000 + 23400 } },
            },
            timestamp: [stamp],
            indicators: { quote: [{ close: [price] }] },
          },
        ],
      },
    })
  })
  const buy = (symbol: string, shares: number) => ({
    id: crypto.randomUUID(),
    symbol,
    side: 'Buy',
    shares,
    condition: { kind: 'open' },
  })
  const power = async () =>
    buyingPower({
      cash: 10000000,
      trades: [],
      positions: [],
      favorites: [],
      orders: (await listOrders(db, 'a').all<MarketOrder>()).results,
    })
  const first = buy('AAPL', 500)
  assert.equal((await post('', first)).status, 201)
  assert.equal((await post('', first)).status, 200)
  assert.equal(await power(), 5000000)
  assert.equal((await post('', buy('MSFT', 501))).status, 409)
  const competing = [buy('MSFT', 500), buy('NVDA', 500)]
  const results = await Promise.all(competing.map((order) => post('', order)))
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
  assert.equal(await power(), 0)
  const immediate = (feed: string) =>
    db
      .prepare(
        "INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created) VALUES('a',?,?,'MSFT','Buy',1,10000,1,1)",
      )
      .bind(feed, crypto.randomUUID())
      .run()
  await assert.rejects(immediate('market'), /Insufficient cash/)
  await immediate('practice')
  const winner = competing[results.findIndex((r) => r.status === 201)]
  assert.equal((await post('/' + winner.id + '/cancel', {})).status, 200)
  assert.equal(await power(), 5000000)
  assert.equal((await post('', buy('MSFT', 500))).status, 201)
  now = start + 10000
  await processMarketOrders(db)
  const rows = (await listOrders(db, 'a').all<MarketOrder>()).results
  assert.equal(rows.find((o) => o.id === first.id)?.status, 'rejected')
  assert.equal(rows.filter((o) => o.status === 'filled').length, 1)
  assert.equal(
    rows.reduce((n, o) => n + (o.reservedCash ?? 0), 0),
    0,
  )
  assert.equal(
    await db.prepare("SELECT cash FROM wallets WHERE owner='a' AND feed='market'").first('cash'),
    5050000,
  )
  await immediate('market')
})

test('queued and conditional orders settle once and remain isolated in local D1', async (t) => {
  const { db, post } = await setupOrders(t)
  const queued = async () => (await listOrders(db, 'a').all<MarketOrder>()).results
  const state = async (id: string) => (await queued()).find((o) => o.id === id)!
  const balance = () =>
    db
      .prepare(
        "SELECT cash,shares FROM wallets JOIN positions USING (owner,feed) WHERE owner='a' AND feed='market' AND symbol='AAPL'",
      )
      .first()
  const fills = () => db.prepare('SELECT count(*) AS n FROM trades').first<number>('n')
  let start = Date.parse('2026-06-22T13:30:00Z')
  let now = start - 3600000,
    last = 120,
    age = 3,
    outage = false,
    calls = 0
  const realFetch = globalThis.fetch
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init: RequestInit) => {
    if (!String(input).startsWith('https://query1.finance.yahoo.com/')) return realFetch(input, init)
    calls++
    if (outage) return new Response('', { status: 503 })
    const priceTime = now < start ? start - 72 * 3600000 : now - age * 1000
    return Response.json({
      chart: {
        result: [
          {
            meta: {
              symbol: 'AAPL',
              regularMarketPrice: last,
              regularMarketTime: priceTime / 1000,
              chartPreviousClose: 120,
              instrumentType: 'EQUITY',
              exchangeName: 'NMS',
              currency: 'USD',
              currentTradingPeriod: { regular: { start: start / 1000, end: start / 1000 + 23400 } },
            },
            timestamp: [priceTime / 1000],
            indicators: { quote: [{ close: [last] }] },
          },
        ],
      },
    })
  })
  const submit = async (side: Side, shares: number, condition: OrderCondition, expected = 201) => {
    const payload = { id: crypto.randomUUID(), symbol: 'AAPL', side, shares, condition }
    const response = await post('', payload)
    assert.equal(response.status, expected, await response.text())
    return payload
  }
  const open = { kind: 'open' } as const
  const buy = await submit('Buy', 10, open)
  assert.equal((await post('', buy)).status, 200)
  assert.equal((await post('', { ...buy, shares: 4 })).status, 409)
  assert.equal((await post('?feed=practice', buy)).status, 400)
  await submit('Sell', 1, open, 409)
  const cancelled = await submit('Buy', 1, open)
  const path = '/' + cancelled.id + '/cancel'
  assert.equal((await post(path, {}, 'b')).status, 404)
  assert.equal((await post(path, {})).status, 200)
  const dip = await submit('Buy', 2, {
    kind: 'percent',
    direction: 'below',
    bps: 1000,
    reference: 'last',
    base: 12000,
  })
  const limit = await submit('Buy', 1, { kind: 'price', direction: 'below', target: 10000 })
  await submit(
    'Buy',
    2,
    { kind: 'percent', direction: 'below', bps: 1000, reference: 'last', base: 20000 },
    409,
  )
  await submit(
    'Buy',
    1,
    { kind: 'percent', direction: 'below', bps: 10000, reference: 'last', base: 12000 },
    400,
  )
  assert.equal((await state(dip.id)).target, 10800)
  assert.equal((await state(dip.id)).reservedCash, 21600)
  assert.equal((await state(limit.id)).reservedCash, 10000)
  await processMarketOrders(db)
  assert.equal(await fills(), 0)
  now = start + 10000
  age = 180
  await processMarketOrders(db)
  outage = true
  await processMarketOrders(db)
  assert.equal(await fills(), 0)
  assert.equal((await state(buy.id)).status, 'pending')
  outage = false
  age = 3
  calls = 0
  last = 125
  await Promise.all([processMarketOrders(db), processMarketOrders(db)])
  assert.equal(calls, 2)
  assert.equal(await fills(), 1)
  assert.equal((await state(buy.id)).status, 'filled')
  assert.equal((await state(cancelled.id)).status, 'cancelled')
  assert.equal((await post('/' + buy.id + '/cancel', {})).status, 409)
  assert.deepEqual(await balance(), { cash: 9875000, shares: 10 })
  await submit('Buy', 1, open, 409)
  const profit = await submit('Sell', 3, {
    kind: 'percent',
    direction: 'above',
    base: 12500,
    reference: 'cost',
    bps: 500,
  })
  const price = await submit('Sell', 4, { kind: 'price', direction: 'above', target: 15000 })
  const competing = await submit('Sell', 10, { kind: 'price', direction: 'above', target: 15100 })
  const run = async (p: number) => {
    now += 60000
    last = p
    await processMarketOrders(db)
  }
  await run(131.24)
  assert.equal(await fills(), 1)
  await run(131.25)
  assert.equal((await state(profit.id)).status, 'filled')
  await run(150)
  assert.equal((await state(price.id)).status, 'filled')
  await run(152)
  assert.equal((await state(competing.id)).status, 'rejected')
  await run(108)
  assert.equal((await state(dip.id)).status, 'filled')
  await run(98)
  assert.equal((await state(limit.id)).observedPrice, 9800)
  await run(95)
  assert.deepEqual(await balance(), { cash: 9875000 + 39375 + 60000 - 21600 - 9800, shares: 6 })
  assert.equal(await fills(), 5)
  assert.deepEqual((await listOrders(db, 'b').all()).results, [])
  assert.equal(await db.prepare("SELECT count(*) AS n FROM trades WHERE feed='practice'").first('n'), 0)
  const tooMuch = await submit('Buy', 999, { kind: 'price', direction: 'above', target: 9900 })
  await run(112)
  assert.equal((await state(tooMuch.id)).status, 'rejected')
  assert.equal(await fills(), 5)
  // A stop below a holding's cost works on the same side as an open sell.
  const stop = await submit('Sell', 1, { kind: 'price', direction: 'below', target: 11500 })
  await processMarketOrders(db)
  assert.equal((await state(stop.id)).status, 'pending') // quote predates the trigger
  await run(108)
  assert.equal((await state(stop.id)).status, 'filled')
  now = start + 8 * 3600000
  const sell = await submit('Sell', 1, open)
  const gap = await submit('Buy', 900, open)
  await processMarketOrders(db)
  assert.equal((await state(sell.id)).status, 'pending')
  start += 86400000
  now = start + 10000
  last = 140
  await processMarketOrders(db)
  assert.equal((await state(sell.id)).observedPrice, 14000)
  assert.equal((await state(sell.id)).status, 'filled')
  assert.equal((await state(gap.id)).status, 'rejected')
  assert.equal(await fills(), 7)
})

test('public rankings order marked equity, redact private fields and respect revocation', async (t) => {
  const { rankings, saveProfile, publicHistory } = await import('../worker/profiles')
  const proxy = await getPlatformProxy<Env>({ persist: false })
  t.after(() => proxy.dispose())
  const db = proxy.env.DB
  for (const file of readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const sql = unstable_splitSqlQuery(readFileSync('migrations/' + file, 'utf8'))
    await db.batch(sql.map((q) => db.prepare(q)))
  }
  for (const id of ['a', 'b', 'c']) {
    await db
      .prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,0,0)')
      .bind(id, id, id + '@example.com')
      .run()
    if (id !== 'c') await saveProfile(db, id, { name: id, language: 'en', published: true, shareValue: true })
  }
  await db
    .prepare(
      "INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created) VALUES('b','market','id','BND','Buy',40,1000,1,1)",
    )
    .run()
  await db
    .prepare(
      "INSERT INTO market_orders(owner,id,symbol,side,shares,kind,direction,target,reference,base,bps,created) VALUES('b','secret','BND','Sell',30,'percent','above',1100,'cost',1000,1000,1)",
    )
    .run()
  await db.prepare("INSERT INTO profile_settings(owner,publicName) VALUES('c','Legacy')").run()
  const prices = async () => [
    {
      symbol: 'BND',
      price: 1200,
      previous: 1100,
      volume: 20,
      name: 'Bonds',
      type: 'ETF' as const,
      time: Date.now(),
    },
  ]
  assert.deepEqual(await rankings(db, prices), [
    {
      rank: 1,
      name: 'b',
      netWorth: 10008000,
      symbols: ['BND'],
      rules: [
        { symbol: 'BND', side: 'Sell', kind: 'percent', direction: 'above', reference: 'cost', bps: 1000 },
      ],
    },
    { rank: 2, name: 'a', netWorth: 10000000, symbols: [], rules: [] },
  ])
  assert.equal((await rankings(db, async () => []))[1].rank, null)
  await saveProfile(db, 'b', {
    name: 'b',
    language: 'en',
    published: true,
    shareValue: true,
    shareHistory: true,
  })
  const key = (await rankings(db, prices))[0].historyKey!
  assert.ok(key)
  await db
    .prepare(
      "INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created) VALUES('b','practice','private','BND','Buy',40,1000,1,1)",
    )
    .run()
  assert.deepEqual(await publicHistory(db, key, 0), {
    trades: [{ side: 'Buy', symbol: 'BND', price: 1000, created: 1 }],
    more: false,
  })
  await saveProfile(db, 'b', {
    name: 'b',
    language: 'en',
    published: true,
    shareValue: true,
    shareHistory: false,
  })
  assert.deepEqual((await publicHistory(db, key, 0)).trades, [])
  await saveProfile(db, 'b', {
    name: 'b',
    language: 'en',
    published: true,
    shareValue: true,
    shareHistory: true,
  })
  const renewed = (await rankings(db, prices))[0].historyKey!
  assert.notEqual(key, renewed)

  const add = (side: string, shares: number, price: number) =>
    db
      .prepare(
        "INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created) VALUES('b','market',?,'BND',?,?,?,2,2)",
      )
      .bind(crypto.randomUUID(), side, shares, price)
  await db.batch([
    add('Buy', 10, 1102),
    add('Sell', 7, 1200),
    add('Sell', 43, 900),
    add('Buy', 1, 800),
    add('Sell', 1, 800),
    ...Array.from({ length: 17 }, () => add('Buy', 1, 1000)),
  ])
  const publishResults = (shareResults: boolean) =>
    saveProfile(db, 'b', {
      name: 'b',
      language: 'en',
      published: true,
      shareValue: true,
      shareHistory: true,
      shareResults,
    })
  assert.equal((await publicHistory(db, renewed, 0)).trades[19].realized, undefined)
  await publishResults(true)
  const first = await publicHistory(db, renewed, 0)
  assert.equal(first.more, true)
  assert.equal(first.trades[17].realized, 0)
  assert.deepEqual(first.trades[19], {
    symbol: 'BND',
    side: 'Sell',
    price: 900,
    created: 2,
    realized: -5177,
    realizedReturn: -5177 / 43877,
  })
  const second = await publicHistory(db, renewed, 1)
  assert.deepEqual(second.trades[0], {
    symbol: 'BND',
    side: 'Sell',
    price: 1200,
    created: 2,
    realized: 1257,
    realizedReturn: 1257 / 7143,
  })
  assert.equal(second.trades[1].realized, undefined)
  await publishResults(false)
  assert.deepEqual((await publicHistory(db, renewed, 1)).trades[0], {
    symbol: 'BND',
    side: 'Sell',
    price: 1200,
    created: 2,
  })
  await publishResults(true)
  assert.deepEqual(
    await rankings(db, async () => {
      await saveProfile(db, 'b', { name: 'b', language: 'en', published: false })
      return prices()
    }),
    [{ rank: 1, name: 'a', netWorth: 10000000, symbols: [], rules: [] }],
  )
  assert.deepEqual((await publicHistory(db, renewed, 0)).trades, [])
})

test('short collateral, partial covers, deficits and consented results use the same signed ledger', async (t) => {
  const { db } = await setupOrders(t)
  const { rankings, saveProfile, publicHistory } = await import('../worker/profiles')
  const trade = (side: Side, shares: number, price: number, short = 1, symbol = 'AAPL') =>
    db
      .prepare(
        "INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created,short) VALUES('a','market',?,?,?,?,?,1,1,?)",
      )
      .bind(crypto.randomUUID(), symbol, side, shares, price, short)
      .run()
  const balance = () =>
    db.prepare("SELECT cash,available FROM balances WHERE owner='a' AND feed='market'").first()
  const pending = () =>
    db
      .prepare(
        "INSERT INTO market_orders(owner,id,symbol,side,shares,kind,created,reservedCash) VALUES('a','hold','MSFT','Buy',500,'open',1,5000000)",
      )
      .run()
  await pending()
  await assert.rejects(trade('Sell', 501, 10000), /Insufficient cash/)
  await trade('Sell', 1, 10000, 1, 'MSFT')
  await trade('Buy', 1, 10000, 1, 'MSFT')
  await trade('Sell', 500, 10000)
  assert.deepEqual(await balance(), { cash: 15000000, available: 5000000 })
  await assert.rejects(trade('Buy', 1, 10000, 0, 'NVDA'), /Insufficient cash/)
  await db.prepare("DELETE FROM market_orders WHERE id='hold'").run()
  await trade('Buy', 1, 10000, 0)
  await trade('Sell', 1, 10000, 0)
  await assert.rejects(trade('Buy', 501, 10000), /Insufficient shares/)
  await trade('Sell', 100, 16000)
  await trade('Buy', 200, 9000)
  assert.deepEqual(await balance(), { cash: 14800000, available: 6000000 })
  await saveProfile(db, 'a', {
    name: 'Alice',
    language: 'en',
    published: true,
    shareValue: true,
    shareHistory: true,
    shareResults: true,
  })
  const [rank] = await rankings(db, async () => [
    { symbol: 'AAPL', price: 9000, previous: 10000, volume: 10, name: 'Apple', type: 'Stock', time: 1 },
  ])
  assert.equal(rank.netWorth, 11200000)
  assert.deepEqual(rank.shorts, ['AAPL'])
  const history = await publicHistory(db, rank.historyKey!, 0)
  assert.deepEqual(history.trades[0], {
    side: 'Buy',
    short: true,
    symbol: 'AAPL',
    price: 9000,
    created: 1,
    realized: 400000,
    realizedReturn: 400000 / 2200000,
  })
  await trade('Buy', 400, 40000)
  assert.deepEqual(await balance(), { cash: -1200000, available: -1200000 })
  await assert.rejects(trade('Buy', 1, 1, 0), /Insufficient cash/)
  await assert.rejects(trade('Buy', 1, 1), /Insufficient shares/)
})

test('Market hedges allocate each side independently and Practice stays one-directional', async (t) => {
  const { db } = await setupOrders(t)
  const { rankings, saveProfile, publicHistory } = await import('../worker/profiles')
  const fill = (side: Side, shares: number, price: number, short = 0, feed = 'market') =>
    db
      .prepare(
        "INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created,short) VALUES('a',?,?,'AAPL',?,?,?,1,1,?)",
      )
      .bind(feed, crypto.randomUUID(), side, shares, price, short)
      .run()
  await fill('Buy', 10, 10000)
  await fill('Sell', 6, 12000, 1)
  await fill('Sell', 2, 11000)
  await fill('Buy', 3, 9000, 1)
  await assert.rejects(fill('Buy', 4, 9000, 1), /Insufficient shares/)
  await assert.rejects(fill('Sell', 9, 11000), /Insufficient shares/)
  assert.deepEqual(
    (await db.prepare("SELECT shares,basis FROM holdings WHERE owner='a' ORDER BY shares").all()).results,
    [
      { shares: -3, basis: 36000 },
      { shares: 8, basis: 80000 },
    ],
  )
  await saveProfile(db, 'a', {
    name: 'Alice',
    language: 'en',
    published: true,
    shareValue: true,
    shareHistory: true,
    shareResults: true,
  })
  const [rank] = await rankings(db, async () => [
    { symbol: 'AAPL', price: 11000, previous: 10000, volume: 10, name: 'Apple', type: 'Stock', time: 1 },
  ])
  assert.deepEqual(rank.symbols, ['AAPL'])
  assert.deepEqual(rank.hedged, ['AAPL'])
  assert.equal(rank.netWorth, 10022000)
  const { trades } = await publicHistory(db, rank.historyKey!, 0)
  assert.deepEqual(
    trades.slice(0, 2).map((t) => t.realized),
    [9000, 2000],
  )
  await fill('Buy', 1, 10000, 0, 'practice')
  await assert.rejects(fill('Sell', 1, 10000, 1, 'practice'), /Conflicting position/)
})
