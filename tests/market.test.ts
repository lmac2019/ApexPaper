import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mostActive, parseQuote, quote, search } from '../worker/market'
import { practice } from '../worker/practice'
import { periods } from '../shared'

const now = Date.parse('2026-06-22T17:00:00Z')
const seconds = now / 1000
function payload(overrides: Record<string, unknown> = {}) {
  return {
    chart: {
      result: [
        {
          meta: {
            symbol: 'AAPL',
            exchangeName: 'NMS',
            shortName: 'Apple Inc.',
            currency: 'USD',
            instrumentType: 'EQUITY',
            regularMarketPrice: 190.52,
            regularMarketTime: seconds - 8,
            chartPreviousClose: 187.5,
            regularMarketVolume: 8010000,
            currentTradingPeriod: { regular: { start: seconds - 12600, end: seconds + 10800 } },
            ...overrides,
          },
          timestamp: [seconds - 600, seconds - 500, seconds - 8],
          indicators: { quote: [{ close: [188.4, null, 190.52] }] },
        },
      ],
    },
  }
}
test('chart converts seconds and cents, skips missing closes and avoids duplicate latest points', () => {
  const q = parseQuote(payload(), 'AAPL', now)
  assert.equal(q.eligible, true)
  assert.equal(q.previous, 18750)
  assert.deepEqual(q.points, [
    { time: now - 600000, price: 18840 },
    { time: now - 8000, price: 19052 },
  ])
})
test('market order eligibility fails closed for old, future, unsupported and out-of-session quotes', () => {
  for (const override of [
    { regularMarketTime: seconds - 121 },
    { regularMarketTime: seconds + 30 },
    { instrumentType: 'INDEX' },
    { currency: 'CAD' },
    { currentTradingPeriod: undefined },
    { currentTradingPeriod: { regular: { start: seconds - 600, end: seconds - 1 } } },
  ]) {
    const q = parseQuote(payload(override), 'AAPL', now)
    assert.equal(q.eligible, false)
    assert.ok(q.reason)
  }
  assert.throws(() => parseQuote(payload(), 'TSLA', now))
  assert.throws(() => parseQuote(payload({ regularMarketPrice: 0 }), 'AAPL', now))
  assert.throws(() => parseQuote({ chart: { result: null } }, 'AAPL', now))
})
test('market provider handles rankings, ticker or name lookups and chart requests', async (t) => {
  t.mock.method(Date, 'now', () => now)
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(init.redirect, 'manual')
    assert.match(new Headers(init.headers).get('User-Agent') ?? '', /^ApexPaper\//)
    requests.push(path)
    const items = [
      {
        symbol: 'AAPL',
        shortName: 'Apple',
        regularMarketVolume: 123,
        regularMarketPreviousClose: 185,
        regularMarketPrice: 190,
      },
      {
        symbol: 'TSLA',
        shortName: 'Tesla',
        regularMarketVolume: 540,
        regularMarketPreviousClose: 155,
        regularMarketPrice: 160,
      },
    ]
    if (path.includes('/screener/'))
      return Response.json({
        finance: {
          result: [
            {
              quotes: items.map((q) => ({
                ...q,
                currency: 'USD',
                exchange: 'NMS',
                quoteType: 'EQUITY',
                regularMarketTime: seconds,
              })),
            },
          ],
        },
      })
    if (path.includes('/search?'))
      return Response.json({
        quotes: [
          { symbol: 'AAPL', shortname: 'Apple', exchange: 'NMS', quoteType: 'EQUITY' },
          { symbol: 'ABC.TO', exchange: 'TOR', quoteType: 'EQUITY' },
        ],
      })
    return Response.json(payload())
  })
  assert.deepEqual(
    (await mostActive('market')).map((s) => s.symbol),
    ['TSLA', 'AAPL'],
  )
  assert.deepEqual(await search('market', 'Apple'), [{ symbol: 'AAPL', name: 'Apple' }])
  assert.equal((await quote('market', 'AAPL', '1D')).price, 19052)
  assert.ok(requests.every((s) => s.startsWith('https://query1.finance.yahoo.com/')))
})
test('provider outage cannot produce synthetic market fills', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }))
  await assert.rejects(quote('market', 'AAPL', '1D', true))
  await assert.rejects(mostActive('market'))
  for (const period of periods) {
    const q = await quote('practice', 'AAPL', period)
    assert.equal(q.eligible, true)
    assert.equal(q.points.at(-1)?.price, q.price)
  }
  assert.equal((await quote('practice', 'XEQT.TO', '1D')).eligible, false)
  await assert.rejects(quote('practice', 'UNKNOWN', '1D'))
})

test('Practice supports names, aliases and exact tickers and excludes comparison assets', async () => {
  for (const [term, symbol] of [
    ['spacex', 'SPCX'],
    ['Space X', 'SPCX'],
    ['spcx', 'SPCX'],
    ['Anthropic', 'ANT'],
    ['ant', 'ANT'],
    ['Apple', 'AAPL'],
    ['BRK.B', 'BRK-B'],
    ['Claude', 'ANT'],
  ]) {
    assert.equal((await search('practice', term))[0].symbol, symbol)
    assert.equal((await quote('practice', symbol, '1D')).eligible, true)
  }
  assert.deepEqual(await search('practice', 'XEQT'), [])
  const rows = await mostActive('practice')
  assert.ok(rows.every((row, i) => i === 0 || row.volume <= rows[i - 1].volume))
})

test('Practice ranges share one history, preserve closed intervals and cover calendar boundaries', () => {
  const end = Date.parse('2024-02-29T18:27:30Z')
  const next = end + 15000
  const starts = [
    '2024-02-28',
    '2024-02-22',
    '2024-01-29',
    '2023-11-29',
    '2023-02-28',
    '2019-02-28',
    '2004-02-29',
  ]
  for (const symbol of ['SPCX', 'ANT', 'NVDA', '^GSPC']) {
    const history = new Map<number, number>()
    for (const [index, period] of periods.entries()) {
      const q = practice(symbol, period, end)
      assert.equal(q.points[0].time, Date.parse(starts[index] + 'T18:27:30Z'))
      assert.deepEqual(q.points.at(-1), { time: end, price: q.price })
      assert.ok(q.points.length >= 280)
      assert.equal(q.open, q.points[0].price)
      assert.equal(q.high, Math.max(...q.points.map((p) => p.price)))
      assert.equal(q.low, Math.min(...q.points.map((p) => p.price)))
      assert.equal(q.price, practice(symbol, '1D', end).price)
      let overlap = 0
      q.points.forEach(({ time, price }, i) => {
        assert.ok(price > 0 && (!i || time > q.points[i - 1].time))
        if (history.has(time)) {
          assert.equal(price, history.get(time))
          overlap++
        }
        history.set(time, price)
      })
      if (index > 0) assert.ok(overlap > 2)
      assert.deepEqual(q.points.slice(1, -1), practice(symbol, period, next).points.slice(1, -1))
    }
  }
  const march = Date.parse('2025-03-31T10:00:00Z')
  assert.equal(practice('ANT', '1M', march).points[0].time, Date.parse('2025-02-28T10:00:00Z'))
})

test('unexpected provider redirects are rejected without following them', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_path: string, init: RequestInit) => {
    assert.equal(init.redirect, 'manual')
    return Response.redirect('https://example.com/', 302)
  })
  await assert.rejects(quote('market', 'NVDA', '1W'), /Market data unavailable/)
})

test('historical replay aligns completed sessions and never appends the present-day quote', async (t) => {
  const { replayHistory } = await import('../worker/market')
  const day = 86400000
  const start = Date.parse('2025-01-02T00:00:00Z')
  const paths: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    paths.push(url)
    const benchmark = url.includes('%5EGSPC')
    const row = payload(benchmark ? { symbol: '^GSPC', instrumentType: 'INDEX' } : {})
    const data = row.chart.result[0]
    data.timestamp = [0, 1, 2, 3, 4].map((i) => (start + i * day + 15 * 3600000) / 1000)
    data.indicators.quote[0].close = benchmark
      ? [5700, null, 5710, 5720, 5850]
      : [180.01, 181.05, null, 182.19, 300]
    return Response.json(row)
  })
  const bars = await replayHistory('AAPL', '2025-01-02', start + 4 * day + 12 * 3600000)
  assert.deepEqual(bars, [
    { time: start, price: 18001, benchmark: 570000 },
    { time: start + 3 * day, price: 18219, benchmark: 572000 },
  ])
  assert.equal(paths.length, 2)
  assert.ok(paths.every((p) => p.endsWith('interval=1d') && p.includes('period1=' + start / 1000)))
  assert.deepEqual(await replayHistory('AAPL', '2026-01-01', start), [])
  assert.equal(paths.length, 2)
})

test('rankings combine real stocks and funds once, drop unsupported rows, and survive a partial outage', async (t) => {
  t.mock.method(Date, 'now', () => now)
  const base = {
    regularMarketTime: seconds,
    regularMarketPrice: 10,
    regularMarketPreviousClose: 9,
    currency: 'USD',
    exchange: 'NMS',
    quoteType: 'EQUITY',
    regularMarketVolume: 100,
  }
  const equities = Array.from({ length: 45 }, (_, i) => ({
    ...base,
    symbol: 'A' + i,
    regularMarketVolume: 100 + i,
  }))
  const funds = [{ ...base, symbol: 'SPY', quoteType: 'ETF', regularMarketVolume: 150 }]
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.includes('/spark?')) return new Response('', { status: 503 })
    const rows = url.includes('_etfs')
      ? funds
      : [
          ...equities,
          ...funds,
          { ...base, symbol: 'BAD', currency: 'CAD' },
          { ...base, symbol: 'OTC', exchange: 'PNK' },
          { ...base, symbol: 'OLD', regularMarketTime: seconds - 5 * 86400, regularMarketVolume: 500 },
        ]
    return Response.json({ finance: { result: [{ quotes: rows }] } })
  })
  const stocks = await mostActive('market')
  assert.equal(stocks.length, 46)
  assert.equal(stocks[0].symbol, 'SPY')
  assert.equal(stocks[0].type, 'ETF')
  assert.equal(stocks[1].symbol, 'A44')
  assert.equal(stocks.at(-1)?.symbol, 'A0')
  assert.equal(stocks[0].time, now)
})

test('history uses regular closes, handles weekend anniversaries, and leaves incomplete periods blank', async (t) => {
  const { performanceHistory } = await import('../worker/market')
  const times = ['2025-06-20', '2025-06-23', '2026-06-12', '2026-06-15', '2026-06-16', '2026-06-22'].map(
    (d) => Date.parse(d + 'T13:30Z') / 1000,
  )
  const paths: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    paths.push(url)
    return Response.json({
      AAPL: { symbol: 'AAPL', timestamp: times, close: [100.25, 110, 113, 115, 118, 124] },
      NEW: { symbol: 'NEW', timestamp: times.slice(2), close: [91, null, 105, 100] },
      IPO: { symbol: 'IPO', timestamp: times.slice(-2), close: [9, 8] },
      BAD: { symbol: 'OTHER', timestamp: times, close: [1, 2, 3, 4, 5, 6] },
    })
  })
  const [a, b, c, d] = await performanceHistory('market', ['NEW', 'AAPL', 'IPO', 'BAD'], now)
  assert.equal(paths.length, 1)
  assert.match(paths[0], /AAPL,BAD,IPO,NEW.*interval=1d/)
  assert.deepEqual(b, {
    symbol: 'AAPL',
    week: 11500,
    year: 10025,
    annual: [11000, 11300, 11500, 11800],
    month: [11300, 11500, 11800],
  })
  assert.deepEqual(a, { symbol: 'NEW', week: 9100, year: null, annual: [9100, 10500], month: [9100, 10500] })
  assert.equal(c.week, null)
  assert.equal(c.year, null)
  assert.equal(d.year, null)
  assert.equal(d.week, null)
})
test('Practice weekly and annual returns match the chart at the ranking snapshot time', async (t) => {
  const { performanceHistory } = await import('../worker/market')
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('Practice must stay offline')
  })
  const list = await mostActive('practice')
  assert.ok(list.length > 40)
  assert.equal(list.find((s) => s.symbol === 'QQQ')?.type, 'ETF')
  const symbols = ['SPY', 'QQQ', 'NVDA', 'TSLA', 'APP']
  const rows = await performanceHistory('practice', symbols, now)
  assert.equal(rows.length, symbols.length)
  for (const row of rows) {
    assert.equal(row.week, practice(row.symbol, '1W', now).points[0].price)
    assert.equal(row.year, practice(row.symbol, '1Y', now).points[0].price)
    assert.equal(row.month.at(-1), practice(row.symbol, '1D', now).previous)
  }
})

test('All retains pre-1970 benchmark weeks and partial cent prices', () => {
  const raw = payload()
  raw.chart.result[0].timestamp[0] = Date.UTC(1928, 0, 2) / 1000
  raw.chart.result[0].indicators.quote[0].close[0] = 0.001
  const q = parseQuote(raw, 'AAPL', now, true)
  assert.deepEqual(q.points[0], { time: Date.UTC(1928, 0, 6), price: 0.1 })
  assert.equal(q.points.at(-1)?.price, q.price)
})

test('company search checks the underlying ticker if only a leveraged fund was returned', async (t) => {
  t.mock.method(globalThis, 'fetch', async (path: string) =>
    path.includes('/search?')
      ? Response.json({
          quotes: [{ symbol: 'ATHX', shortname: '2x Anthropic ETF', exchange: 'NMS', quoteType: 'ETF' }],
        })
      : Response.json(payload({ symbol: 'ANT', shortName: 'Anthropic, PBC' })),
  )
  assert.deepEqual(
    (await search('market', 'Anthropic')).map((s) => s.symbol),
    ['ANT', 'ATHX'],
  )
})

test('week and month charts compress closures and invert the cursor scale at trades and quotes', async () => {
  const { chartScale } = await import('../src/chartScale')
  for (const minutes of [15, 60]) {
    const interval = minutes * 60000
    const times = [0, interval, 68 * 3600000, 68 * 3600000 + interval]
    const scale = chartScale(
      times.map((time) => ({ time, price: 100 })),
      interval,
    )
    assert.equal(scale.ratio(times[2]), 2 / 3)
    for (const time of [...times, interval / 2, 30 * 3600000])
      assert.ok(Math.abs(scale.time(scale.ratio(time)) - time) < 0.01)
  }
})

test('extra discovery pages honor offsets, current session, duplicates and end of results', async (t) => {
  const { discover } = await import('../worker/market')
  const day = 86400000
  const paths: URL[] = []
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const url = new URL(path)
    paths.push(url)
    const price = {
      exchange: 'NMS',
      quoteType: 'EQUITY',
      currency: 'USD',
      regularMarketTime: seconds,
      regularMarketPrice: 123,
      regularMarketPreviousClose: 120,
      regularMarketVolume: 1234,
    }
    const quotes = [
      { ...price, symbol: 'NEW' },
      { ...price, symbol: 'OLD', regularMarketTime: seconds - 86400 },
      { ...price, symbol: 'HOT', regularMarketVolume: 3456 },
    ]
    return Response.json({ finance: { result: [{ quotes, total: 2000 }] } })
  })
  const session = Math.floor(now / day)
  const first = await discover(0, session)
  assert.equal(paths[0].searchParams.get('start'), '50')
  assert.equal(first.more, true)
  assert.deepEqual(
    first.stocks.map((s) => s.symbol),
    ['HOT', 'NEW'],
  )
  const last = await discover(9, session)
  assert.equal(paths.at(-1)?.searchParams.get('start'), '2300')
  assert.equal(last.more, false)
})

test('CAD trading requires a Toronto CAD security and remains isolated from USD', () => {
  const tsx = { symbol: 'RY.TO', currency: 'CAD', exchangeName: 'TOR' }
  assert.equal(parseQuote(payload(tsx), 'RY.TO', now).eligible, false)
  assert.equal(parseQuote(payload(tsx), 'RY.TO', now, false, true).eligible, true)
  for (const invalid of [
    { currency: 'USD' },
    { exchangeName: 'NYQ' },
    { instrumentType: 'INDEX' },
    { regularMarketTime: seconds - 121 },
  ]) {
    assert.equal(parseQuote(payload({ ...tsx, ...invalid }), 'RY.TO', now, false, true).eligible, false)
  }
})

test('Canadian venue and listing suffix must agree', () => {
  for (const [symbol, exchangeName] of [
    ['ANTH.NE', 'NEO'],
    ['AAA.V', 'VAN'],
    ['AAA.CN', 'CNQ'],
    ['RY.TO', 'TOR'],
  ]) {
    const raw = payload({ symbol, exchangeName, currency: 'CAD' })
    assert.equal(parseQuote(raw, symbol, now, false, true).eligible, true)
    assert.equal(
      parseQuote(payload({ symbol, exchangeName: 'NYQ', currency: 'CAD' }), symbol, now, false, true)
        .eligible,
      false,
    )
  }
})

test('Canadian discovery follows the screener into TSX and Venture directory groups', async (t) => {
  const { discoverCanada } = await import('../worker/canada')
  const session = Math.floor(now / 86400000)
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    const url = new URL(path)
    if (url.pathname.includes('screener')) {
      assert.equal(url.searchParams.get('scrIds'), 'most_actives_ca')
      assert.equal(url.searchParams.get('start'), '200')
      return Response.json({ finance: { result: [{ quotes: [], total: 200 }] } })
    }
    if (url.hostname === 'www.tsx.com')
      return Response.json({ results: [{ symbol: 'ABC.B' }, { symbol: 'ABC.B' }, { symbol: 'BAD/!' }] })
    const symbol = url.searchParams.get('symbols')!
    assert.ok(['ABC-B.TO', 'ABC-B.V'].includes(symbol))
    return Response.json({
      spark: {
        result: [
          {
            symbol,
            response: [
              {
                meta: {
                  symbol,
                  exchangeName: symbol.endsWith('.V') ? 'VAN' : 'TOR',
                  instrumentType: 'EQUITY',
                  currency: 'CAD',
                  regularMarketPrice: 102,
                  chartPreviousClose: 100,
                  regularMarketTime: seconds,
                  regularMarketVolume: 100,
                },
              },
            ],
          },
        ],
      },
    })
  })
  assert.equal((await discoverCanada(0, session)).next, 100)
  const first = await discoverCanada(100, session)
  assert.equal(first.next, 200)
  assert.deepEqual(
    first.stocks.map((r) => r.symbol),
    ['ABC-B.TO'],
  )
  assert.equal((await discoverCanada(2800, session)).stocks[0].symbol, 'ABC-B.V')
  assert.equal((await discoverCanada(5400, session)).next, null)
  assert.equal((await discoverCanada(100, session + 1)).stocks.length, 0)
})

test('Canadian search requests local listings and CDRs, deduplicates and preserves issuer names', async (t) => {
  const { searchCanada, canadaMatches } = await import('../worker/market')
  const terms = new Set<string>()
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const params = new URL(url).searchParams
    if (params.has('q')) {
      terms.add(params.get('q')!)
      assert.equal(params.get('region'), 'CA')
      return Response.json({
        quotes: [
          { symbol: 'ANT', exchange: 'NMS', shortname: 'Anthropic', quoteType: 'EQUITY' },
          { symbol: 'ANTH.NE', exchange: 'NEO', shortname: 'Anthropic CDR', quoteType: 'ETF' },
          { symbol: 'ANTH.TO', exchange: 'NEO', shortname: 'Wrong exchange', quoteType: 'ETF' },
        ],
      })
    }
    return Response.json({
      spark: {
        result: [
          {
            symbol: 'ANTH.NE',
            response: [
              {
                meta: {
                  symbol: 'ANTH.NE',
                  exchangeName: 'NEO',
                  currency: 'CAD',
                  instrumentType: 'ETF',
                  regularMarketTime: seconds,
                  regularMarketVolume: 200,
                  regularMarketPrice: 40,
                  chartPreviousClose: 39,
                },
              },
            ],
          },
        ],
      },
    })
  })
  assert.deepEqual(await searchCanada('ANTH'), [{ symbol: 'ANTH.NE', name: 'Anthropic CDR' }])
  assert.deepEqual(terms, new Set(['ANTH', 'ANTH.TO', 'ANTH CDR']))
  const [match] = await canadaMatches('Anthropic')
  assert.equal(match.name, 'Anthropic CDR')
  assert.equal(match.type, 'Stock')
})
