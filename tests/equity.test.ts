import { test } from 'node:test'
import assert from 'node:assert/strict'
import { positionDays, equityHistory, usdDayChange, tradePeriod } from '../src/equity'
import { initialCash, type Fill, type Quote } from '../shared'
import { marketOpenAt, refreshDelay } from '../src/marketCalendar'
import { series, seriesInput } from '../worker/series'

const buy: Fill = {
  symbol: 'AAPL',
  price: 10000,
  shares: 2,
  quoteTime: 2,
  created: 2,
  requestId: 'a',
  side: 'Buy',
}
const sale: Fill = { ...buy, price: 10100, shares: 1, quoteTime: 4, created: 4, requestId: 'b', side: 'Sell' }
test('Total uses CAD settlement on both sides and retains historical holdings after a partial sale', () => {
  const ledger = {
    trades: [
      { ...sale, settled: 13900 },
      { ...buy, settled: 28460 },
    ],
  }
  const prices = {
    AAPL: [
      { time: 2, price: 14000 },
      { time: 3, price: 14100 },
      { time: 4, price: 14200 },
    ],
  }
  const result = equityHistory(ledger, prices, 1, 5, initialCash - 260)
  assert.deepEqual(
    result.points.map((p) => p.price - initialCash),
    [0, -460, -260, -360, -260],
  )
  assert.equal(result.missing, false)
  assert.deepEqual(equityHistory(ledger, prices, 3, 5, initialCash - 260).points, result.points.slice(2))
})
test('Total omits unpriced holdings and accounts for income and reinvestment exactly once', () => {
  const income = [{ symbol: 'AAPL', amount: 10100, reinvested: 10000, credited: 2, exDate: 1, shares: 2 }]
  const result = equityHistory(
    { income, trades: [{ ...buy, shares: 1 }] },
    { AAPL: [{ time: 3, price: 10200 }], MSFT: [{ time: 2, price: 99 }] },
    1,
    4,
    initialCash + 10200,
  )
  assert.equal(result.missing, true)
  assert.deepEqual(
    result.points.map((p) => p.price - initialCash),
    [0, 10300, 10200],
  )
})
test('USD day change uses opening holdings and proceeds of a closed position', () => {
  const portfolio = { trades: [sale], positions: [], cash: initialCash + 100, favorites: [] }
  assert.equal(
    usdDayChange(portfolio, new Map([['AAPL', { time: 5, previous: 9900 } as Quote]]), portfolio.cash, false),
    200,
  )
  assert.equal(usdDayChange(portfolio, new Map(), portfolio.cash, true, 10), null)
})
test('polling pauses overnight and across Canadian and US holidays and resumes at the bell', () => {
  const time = Date.parse('2026-07-01T16:00Z')
  assert.equal(marketOpenAt('cad', time), false)
  assert.equal(refreshDelay('market', true, time), 15000)
  assert.equal(refreshDelay('cad', true, time), Date.parse('2026-07-02T13:30:01Z') - time)
  assert.equal(refreshDelay('practice', false, time), false)
  assert.equal(marketOpenAt('market', Date.parse('2026-11-27T18:01Z')), false)
  assert.equal(marketOpenAt('cad', Date.parse('2026-11-27T18:01Z')), true)
})
test('series endpoint validates account, tickers and batch size and applies historical CAD rates only to equity', async (t) => {
  const input = { account: 'cad', period: '1D', purpose: 'equity', symbols: 'AAPL,RY.TO' }
  for (const invalid of [
    { symbols: 'AAPL&test' },
    { account: 'market' },
    { symbols: Array.from({ length: 21 }, (_, i) => 'T' + i).join(',') },
  ])
    assert.equal(seriesInput.safeParse({ ...input, ...invalid }).success, false)
  const time = Date.parse('2025-01-03T17:00Z')
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    url.includes('bankofcanada')
      ? Response.json({ observations: [{ d: '2025-01-02', FXUSDCAD: { v: '1.4' } }] })
      : Response.json(
          Object.fromEntries(
            ['AAPL', 'RY.TO'].map((symbol) => [symbol, { symbol, timestamp: [time / 1000], close: [100] }]),
          ),
        ),
  )
  const data = await series(seriesInput.parse(input))
  assert.equal(data.AAPL[0].price, 14000)
  assert.equal(data['RY.TO'][0].price, 10000)
  assert.equal((await series(seriesInput.parse({ ...input, purpose: 'trend' }))).AAPL[0].price, 10000)
})

test('M33 history requests accept legacy spans and US benchmark symbols', () => {
  for (const [span, period] of Object.entries({
    day: '1D',
    week: '1W',
    month: '1M',
    year: '1Y',
    daily: '5Y',
  })) {
    const parsed = seriesInput.parse({ span, account: 'market', symbols: 'VT,^GSPC,^IXIC' })
    assert.equal(parsed.period, period)
    assert.equal(parsed.purpose, 'equity')
  }
  assert.equal(seriesInput.parse({ span: 'daily', account: 'practice', symbols: 'VT' }).period, '1Y')
  assert.equal(seriesInput.safeParse({ span: 'week', account: 'cad', symbols: '^GSPC' }).success, false)
})

test('Total waits for completed bars and shows a gap instead of reusing yesterday’s price', () => {
  const { points, missing } = equityHistory(
    { trades: [buy] },
    {
      AAPL: [
        { time: 2, price: 10000 },
        { time: 4, price: 10100 },
      ],
      MSFT: [{ time: 3, price: 15000 }],
    },
    0,
    6,
    initialCash + 300,
    1,
  )
  assert.equal(missing, true)
  assert.deepEqual(
    points.map((p) => p.time),
    [2, 3, 5, 6],
  )
  assert.equal(points[2].gap, true)
  assert.equal(points[2].price, initialCash + 200)
})
test('trade links open a chart range covering the selected fill', () => {
  const now = Date.now()
  assert.deepEqual(
    [0, 2, 10, 45, 160, 1000, 2200].map((days) => tradePeriod(now - days * 86400000, now)),
    ['1D', '1W', '1M', '3M', '1Y', '5Y', 'All'],
  )
})

test('day gain uses opening shares, intraday settlement, shorts and missing quotes', () => {
  const quote = { price: 14000, previous: 13500, time: 5 }
  const daily = positionDays(
    {
      trades: [
        { ...buy, settled: 28460 },
        { ...sale, settled: 13900 },
      ],
    },
    2,
  )
  assert.deepEqual(daily('AAPL', 1, quote), { value: -560, base: 28460 })
  assert.deepEqual(daily('AAPL', 2, quote), { value: -60, base: 41960 })
  assert.deepEqual(daily('TSLA', -3, quote), { value: -1500, base: 40500 })
  assert.equal(daily('TSLA', -3, { ...quote, time: 1 }), null)
  assert.equal(daily('TSLA', 1), null)
})

test('daily returns split long and short fills and sum both opening exposures', () => {
  const trades: Fill[] = [buy, { ...sale, short: true, price: 10500 }]
  const prices = { price: 11000, previous: 10000, time: 5 }
  const day = positionDays({ trades }, 1)
  assert.deepEqual(day('AAPL', 2, prices), { value: 2000, base: 20000 })
  assert.deepEqual(day('AAPL', -1, prices), { value: -500, base: 10500 })
  const portfolio = {
    cash: 9990500,
    trades: [],
    favorites: [],
    positions: [
      { symbol: 'AAPL', shares: 2, basis: 20000 },
      { symbol: 'AAPL', shares: -1, basis: 10500 },
    ],
  }
  assert.equal(usdDayChange(portfolio, new Map([['AAPL', prices as Quote]]), 10001500, false), 1000)
})
