import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import type { Env } from '../worker/auth'
import { day, impact, performance } from '../income'
import { parseFund, settleIncome } from '../worker/funds'
import type { Quote } from '../shared'
test('ETF returns include ex-date cash and yield uses a trailing year', () => {
  const end = Date.UTC(2026, 1, 1)
  const raw = {
    chart: {
      result: [
        {
          meta: { symbol: 'BND', currency: 'USD', instrumentType: 'ETF', regularMarketTime: end / 1000 },
          timestamp: [end - 365 * day, end - day, end].map((t) => t / 1000),
          indicators: { quote: [{ close: [100, 98, 100] }] },
          events: { dividends: { a: { date: (end - day) / 1000, amount: 2 } } },
        },
      ],
    },
  }
  const d = performance(parseFund(raw, 'BND'))!
  assert.equal(d.yield, 0.02)
  assert.equal(d.priceChange, 0)
  assert(Math.abs(d.total! - 2 / 98) < 1e-10)
  assert.equal(impact('BND', 1), -0.06)
  assert.throws(() => parseFund(raw, 'SPY'))
})
test('Market ETF income is eligible by ex-date, once per owner, whole-share opt-in only', async (t) => {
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
  const ex = Date.UTC(2026, 5, 15),
    now = ex + 7 * day + 15 * 3600000
  const trade = (user: string, feed: string, n: number, time: number) =>
    db
      .prepare(
        "INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created) VALUES(?,?,?,'BND',?,?,1000,?,?)",
      )
      .bind(user, feed, crypto.randomUUID(), n > 0 ? 'Buy' : 'Sell', Math.abs(n), time, time)
  await db.batch([
    trade('a', 'market', 110, ex - day),
    trade('a', 'market', 5, ex),
    trade('a', 'practice', 100, ex - day),
    trade('b', 'market', 100, ex - day),
    trade('b', 'market', -100, ex + day),
    db.prepare("UPDATE wallets SET reinvest=1 WHERE owner='a' AND feed='market'"),
  ])
  const q = {
    symbol: 'BND',
    price: 1000,
    time: now,
    sessionEnd: now + day,
    isETF: true,
    marketState: 'open',
    eligible: true,
  } as Quote
  const run = (time = now) =>
    settleIncome(
      db,
      'BND',
      {
        prices: [],
        events: [
          { time: ex, amount: 0.1 },
          { time: ex - 10 * day, amount: 2 },
        ],
      },
      q,
      time,
      ex - day,
    )
  await run(ex + 6 * day)
  assert.equal(await db.prepare('SELECT count(*) AS n FROM income').first('n'), 0)
  await Promise.all([run(), run()])
  assert.deepEqual(
    (await db.prepare('SELECT owner,amount,reinvested FROM income ORDER BY owner').all()).results,
    [
      { owner: 'a', amount: 1100, reinvested: 1000 },
      { owner: 'b', amount: 1000, reinvested: 0 },
    ],
  )
  assert.equal(
    await db.prepare("SELECT cash FROM wallets WHERE owner='a' AND feed='market'").first('cash'),
    10000000 - 115000 + 100,
  )
  assert.equal(
    await db.prepare("SELECT shares FROM positions WHERE owner='a' AND feed='market'").first('shares'),
    116,
  )
  assert.equal(await db.prepare("SELECT cash FROM wallets WHERE owner='b'").first('cash'), 10001000)

  // A late check cannot reinvest at yesterday's quote, including after an earlier reinvestment.
  await settleIncome(
    db,
    'BND',
    { prices: [], events: [{ time: ex + day, amount: 1 }] },
    q,
    now + day,
    ex - day,
  )
  assert.deepEqual(
    await db
      .prepare("SELECT amount,reinvested FROM income WHERE owner='a' AND exDate=?")
      .bind(ex + day)
      .first(),
    { amount: 11500, reinvested: 0 },
  )
  assert.equal(
    await db.prepare("SELECT cash FROM wallets WHERE owner='a' AND feed='market'").first('cash'),
    10000000 - 115000 + 100 + 11500,
  )
})
