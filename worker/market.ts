import { z } from 'zod'
import { bondFunds } from '../shared'
import { findPractice, practice, practiceActive, practiceHistory } from './practice'
import type { Quote, Period, Instrument, Feed, RankedStock, PriceHistory, ReplayDay } from '../shared'

export const ticker = z.string().regex(/^[A-Z][A-Z0-9-]{0,11}$/)
export const chartSymbol = z.union([ticker, z.enum(['XEQT.TO', '^GSPC', '^IXIC'])])

const windows: Record<Period, [string, string]> = {
  '1D': ['1d', '5m'],
  '1W': ['5d', '15m'],
  '1M': ['1mo', '1h'],
  '3M': ['3mo', '1d'],
  '1Y': ['1y', '1d'],
  '5Y': ['5y', '1wk'],
  All: ['max', '1wk'],
}
const host = 'https://query1.finance.yahoo.com'
export async function request(path: string, ttl: number) {
  const response = await fetch(host + path, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'ApexPaper/0.1 (+https://apexpaper.tradepractice.workers.dev)',
    },
    // Workers supports manual redirects across compatibility dates. Reject 3xx below.
    redirect: 'manual',
    signal: AbortSignal.timeout(7000),
    cf: ttl
      ? { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '400-599': -1 } }
      : { cacheTtl: 0 },
  })
  if (!response.ok) {
    console.warn('Market provider HTTP status', response.status)
    throw new Error('Market data unavailable')
  }
  return response.json()
}
const nameFields = z.object({
  symbol: z.string(),
  shortName: z.string().nullish(),
  longName: z.string().nullish(),
  shortname: z.string().nullish(),
  longname: z.string().nullish(),
})
function display(q: z.infer<typeof nameFields>) {
  const name = (q.shortName || q.shortname || q.longName || q.longname || q.symbol).trim()
  return q.symbol === 'SPCX' && name.startsWith('Space Exploration Technologies') ? 'SpaceX' : name
}
const num = z.number().positive()
const chart = z.object({
  chart: z.object({
    result: z
      .array(
        z.object({
          meta: nameFields.extend({
            regularMarketTime: num,
            regularMarketPrice: num,
            previousClose: num.optional(),
            chartPreviousClose: num,
            currency: z.string(),
            exchangeName: z.string(),
            instrumentType: z.string(),
            regularMarketVolume: z.number().optional(),
            currentTradingPeriod: z.object({ regular: z.object({ start: num, end: num }) }).optional(),
          }),
          // All-history benchmarks include dates before the Unix epoch.
          timestamp: z.array(z.number().int()),
          indicators: z.object({
            quote: z.array(z.object({ close: z.array(z.number().nullable()) })).min(1),
          }),
        }),
      )
      .min(1),
  }),
})
const cents = (n: number) => Math.round(n * 100)
type Metadata = z.infer<typeof chart>['chart']['result'][number]['meta']
const exchanges = ['NMS', 'NGM', 'NCM', 'NYQ', 'PCX', 'ASE', 'BTS'] as const
function supportedStock(m: Metadata) {
  return (
    m.currency === 'USD' &&
    ['EQUITY', 'ETF'].includes(m.instrumentType) &&
    exchanges.some((exchange) => exchange === m.exchangeName)
  )
}
export const canadianSymbol = z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,17}\.(TO|V|NE|CN)$/)
const canadianExchanges = z.enum(['TOR', 'VAN', 'NEO', 'CNQ'])
export function matchesCanada(symbol: string, exchange: string) {
  const venue = canadianExchanges.safeParse(exchange)
  return venue.success && symbol.endsWith({ TOR: '.TO', VAN: '.V', NEO: '.NE', CNQ: '.CN' }[venue.data])
}
export function parseQuote(
  raw: unknown,
  symbol: string,
  now: number,
  weekly = false,
  canadian = false,
): Quote {
  const { meta: m, timestamp, indicators } = chart.parse(raw).chart.result[0]
  if (m.symbol !== symbol) throw new Error('Mismatched symbol')
  const time = m.regularMarketTime * 1000,
    price = cents(m.regularMarketPrice)
  const points = timestamp.flatMap((sec, i) => {
    const v = indicators.quote[0].close[i]
    if (!v || v <= 0 || sec * 1000 >= time) return []
    // Weekly buckets start on Monday. Label completed weeks by Friday and
    // use the current quote for the unfinished week. Keep split-adjusted precision.
    const stamp = weekly ? (sec + 4 * 86400) * 1000 : sec * 1000
    return stamp < time ? [{ time: stamp, price: weekly ? v * 100 : cents(v) }] : []
  })
  points.push({ time, price })
  const prices = points.map((p) => p.price)
  const session = m.currentTradingPeriod?.regular
  const marketState =
    !(canadian
      ? canadianSymbol.safeParse(symbol).success &&
        m.currency === 'CAD' &&
        matchesCanada(symbol, m.exchangeName) &&
        ['EQUITY', 'ETF'].includes(m.instrumentType)
      : supportedStock(m)) ||
    price < 1 ||
    price > 100000000
      ? 'unsupported'
      : !session || session.end <= session.start
        ? 'unavailable'
        : now < session.start * 1000 || now >= session.end * 1000
          ? 'closed'
          : time < session.start * 1000 ||
              time >= session.end * 1000 ||
              time > now + 5000 ||
              now - time > 120000
            ? 'stale'
            : 'open'
  const reason = {
    unsupported: canadian
      ? 'Only supported Canadian stocks and ETFs priced in CAD are tradable.'
      : 'Only supported US stocks and ETFs are tradable.',
    unavailable: 'Market hours unavailable. Refresh before trading.',
    closed: 'Market closed. Queue for the next regular session.',
    stale: 'Quote delayed or stale.',
    open: '',
  }[marketState]
  return {
    symbol,
    name: display(m),
    exchange: m.exchangeName,
    isETF: m.instrumentType === 'ETF',
    price,
    previous: cents(m.previousClose || m.chartPreviousClose),
    time,
    volume: m.regularMarketVolume || 0,
    currency: m.currency,
    marketState,
    sessionEnd: session ? session.end * 1000 : undefined,
    eligible: marketState === 'open',
    reason,
    points,
    open: prices[0],
    high: Math.max(...prices),
    low: Math.min(...prices),
  }
}
export async function quote(feed: Feed | 'cad', symbol: string, period: Period, fresh = false) {
  if (feed === 'practice') return practice(symbol, period, Date.now())
  const [range, interval] = windows[period]
  // Yahoo's max shortcut can truncate older listings.
  const window =
    period === 'All'
      ? 'period1=-2208988800&period2=' + Math.ceil(Date.now() / 86400000) * 86400
      : 'range=' + range
  const data = await request(
    '/v8/finance/chart/' + encodeURIComponent(symbol) + '?' + window + '&interval=' + interval,
    fresh ? 0 : 10,
  )
  return parseQuote(data, symbol, Date.now(), interval === '1wk', feed === 'cad')
}
const ranked = nameFields.extend({
  symbol: ticker,
  quoteType: z.enum(['EQUITY', 'ETF']),
  exchange: z.enum(exchanges),
  currency: z.literal('USD'),
  regularMarketTime: num,
  regularMarketPrice: num,
  regularMarketPreviousClose: num,
  regularMarketVolume: z.number().nonnegative(),
})
const cadRanked = ranked.extend({
  symbol: canadianSymbol,
  exchange: canadianExchanges,
  currency: z.literal('CAD'),
})
function rankingRow(item: unknown, canadian = false): RankedStock[] {
  const parsed = (canadian ? cadRanked : ranked).safeParse(item)
  if (!parsed.success) return []
  const q = parsed.data
  if (canadian && !matchesCanada(q.symbol, q.exchange)) return []
  const cdr = canadian && /\bCDR\b/i.test(display(q))
  const price = cents(q.regularMarketPrice),
    previous = cents(q.regularMarketPreviousClose)
  if (!price || !previous || price > 100000000) return []
  return [
    {
      symbol: q.symbol,
      type: !cdr && q.quoteType === 'ETF' ? 'ETF' : 'Stock',
      name: cdr ? display(q) : display({ ...q, shortName: q.longName || q.shortName }),
      price,
      previous,
      volume: q.regularMarketVolume,
      time: q.regularMarketTime * 1000,
    },
  ]
}

export async function screenPage(id: string, count: number, start = 0, canadian = false) {
  const fields =
    'symbol,shortName,longName,quoteType,exchange,currency,regularMarketTime,regularMarketPrice,regularMarketPreviousClose,regularMarketVolume'
  const data = await request(
    '/v1/finance/screener/predefined/saved?scrIds=' +
      id +
      '&count=' +
      count +
      '&start=' +
      start +
      '&fields=' +
      fields,
    15,
  )
  const schema = z.object({
    finance: z.object({
      result: z.array(z.object({ total: z.number().optional(), quotes: z.array(z.unknown()) })).min(1),
    }),
  })
  const { quotes, total } = schema.parse(data).finance.result[0]
  return {
    stocks: quotes.flatMap((item) => rankingRow(item, canadian)),
    hasMore:
      quotes.length > 0 && (total === undefined ? quotes.length >= count : start + quotes.length < total),
  }
}
async function screen(id: string, count: number) {
  return (await screenPage(id, count)).stocks
}

// Only request additional screeners as the visitor reaches the end of a batch.
// Page numbers select fixed provider queries, never arbitrary URLs or fields.
const stockPages: [string, number][][] = [
  [
    ['day_gainers', 0],
    ['day_losers', 0],
    ['growth_technology_stocks', 0],
  ],
  [
    ['aggressive_small_caps', 0],
    ['small_cap_gainers', 0],
  ],
  [
    ['undervalued_growth_stocks', 0],
    ['undervalued_large_caps', 0],
  ],
  [
    ['aggressive_small_caps', 250],
    ['undervalued_growth_stocks', 250],
  ],
]
export async function discover(page: number, session: number) {
  const stockQueries = stockPages[page] ?? []
  const [funds, ...groups] = await Promise.all([
    screenPage('most_actives_etfs', 250, 50 + 250 * page),
    ...stockQueries.map(([id, start]) => screenPage(id, 250, start)),
  ])
  const seen = new Map<string, RankedStock>()
  for (const group of [funds, ...groups])
    for (const row of group.stocks) {
      if (Math.floor(row.time / day) !== session || row.time > Date.now() + 60000) continue
      const prev = seen.get(row.symbol)
      if (!prev || row.time > prev.time) seen.set(row.symbol, row)
    }
  return {
    stocks: [...seen.values()].sort((a, b) => b.volume - a.volume || a.symbol.localeCompare(b.symbol)),
    more: page < 99 && (funds.hasMore || page + 1 < stockPages.length),
    moreStocks: page + 1 < stockPages.length,
  }
}

// Keep common instruments discoverable even on days they miss a screener cutoff.
// A single batched request also lets the list survive a screener outage.
const popular = [
  'SPY',
  'QQQ',
  'VOO',
  'VTI',
  'IWM',
  'DIA',
  'GLD',
  'SCHD',
  'VGT',
  'NVDA',
  'AAPL',
  'TSLA',
  'APP',
  'MSFT',
  'GOOGL',
  'AMZN',
  'META',
  'AMD',
  'AVGO',
]
export async function marketBatch(symbols: string[], canadian = false) {
  const data = await request('/v7/finance/spark?symbols=' + symbols.join(',') + '&range=1d&interval=1d', 15)
  const schema = z.object({ spark: z.object({ result: z.array(z.unknown()) }) })
  const record = z.object({
    symbol: canadian ? canadianSymbol : ticker,
    response: z.array(z.object({ meta: z.record(z.string(), z.unknown()) })).min(1),
  })
  return schema.parse(data).spark.result.flatMap((raw) => {
    const item = record.safeParse(raw)
    if (!item.success) return []
    const meta = item.data.response[0].meta
    if (item.data.symbol !== meta.symbol || !symbols.includes(item.data.symbol)) return []
    return rankingRow(
      {
        ...meta,
        quoteType: meta.instrumentType,
        exchange: meta.exchangeName,
        regularMarketPreviousClose: meta.chartPreviousClose,
      },
      canadian,
    )
  })
}

export async function mostActive(feed: Feed): Promise<RankedStock[]> {
  if (feed === 'practice') return practiceActive(Date.now())
  return latestListings([
    screen('most_actives', 250),
    screen('most_actives_etfs', 50),
    marketBatch(popular),
    marketBatch(bondFunds),
  ])
}
export async function latestListings(requests: Promise<RankedStock[]>[]) {
  const sources = await Promise.allSettled(requests)
  const stocks = new Map<string, RankedStock>()
  for (const source of sources) {
    if (source.status === 'rejected') continue
    for (const row of source.value) {
      if (row.time > Date.now() + 60000) continue
      const existing = stocks.get(row.symbol)
      if (!existing || row.time > existing.time) stocks.set(row.symbol, row)
    }
  }
  if (!stocks.size) throw new Error('No ranked instruments')
  // A screener can retain a halted or delisted ticker's last trading volume.
  // Compare volumes only within the latest reported regular session.
  const rows = [...stocks.values()]
  const session = Math.floor(Math.max(...rows.map((row) => row.time)) / day) * day
  return rows
    .filter((row) => row.time >= session)
    .sort((a, b) => b.volume - a.volume || a.symbol.localeCompare(b.symbol))
}

const day = 86400000
// US regular sessions start and end on the same UTC date. Compare with the last
// close on or before each anniversary, allowing weekends and exchange holidays.
function references(symbol: string, raw: unknown, session: number): PriceHistory {
  const result: PriceHistory = { symbol, week: null, year: null, month: [], annual: [] }
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('symbol' in raw) ||
    raw.symbol !== symbol ||
    !('timestamp' in raw) ||
    !Array.isArray(raw.timestamp) ||
    !('close' in raw) ||
    !Array.isArray(raw.close) ||
    raw.timestamp.length !== raw.close.length
  )
    return result
  const week = session - 7 * day
  const date = new Date(session)
  const year = date.getUTCFullYear() - 1
  const month = date.getUTCMonth()
  const anniversary = Date.UTC(
    year,
    month,
    Math.min(date.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate()),
  )
  let last = 0
  for (let i = 0; i < raw.timestamp.length; i++) {
    const stamp = raw.timestamp[i],
      value = raw.close[i]
    if (!Number.isFinite(stamp) || !Number.isFinite(value) || value <= 0) continue
    const t = Math.floor(stamp / 86400) * day
    if (t >= session || t <= last) continue
    last = t
    const price = cents(value)
    if (!price) continue
    if (t <= anniversary && t >= anniversary - 6 * day) result.year = price
    if (t <= week && t >= week - 6 * day) result.week = price
    if (t > anniversary) result.annual.push(price)
    if (t >= session - 30 * day) result.month.push(price)
  }
  return result
}
export async function performanceHistory(
  feed: Feed,
  symbols: string[],
  asOf: number,
): Promise<PriceHistory[]> {
  if (feed === 'practice') return practiceHistory(symbols, asOf)
  // Request enough daily history to include the session before a weekend anniversary.
  const data = await request(
    '/v8/finance/spark?symbols=' + [...symbols].sort().join(',') + '&range=2y&interval=1d',
    600,
  )
  const rows = z.record(z.string(), z.unknown()).parse(data)
  const result = symbols.map((symbol) => references(symbol, rows[symbol], Math.floor(asOf / day) * day))
  if (!result.some((row) => row.month.length || row.year)) throw new Error('No historical prices')
  return result
}

export async function searchCanada(term: string): Promise<Instrument[]> {
  const upper = term.trim().toUpperCase()
  const listed = canadianSymbol.safeParse(upper).success
  const terms = [term]
  if (!listed && /^[A-Z0-9-]{1,7}$/.test(upper)) terms.push(upper + '.TO')
  if (!listed && term.length >= 3 && !/CDR/i.test(term)) terms.push(term + ' CDR')
  const responses = await Promise.allSettled(
    terms.map((q) =>
      request(
        '/v1/finance/search?region=CA&lang=en-CA&newsCount=0&quotesCount=40&q=' + encodeURIComponent(q),
        300,
      ),
    ),
  )
  const hits = new Map<string, Instrument>()
  const schema = nameFields.extend({
    symbol: canadianSymbol,
    exchange: canadianExchanges,
    quoteType: z.enum(['EQUITY', 'ETF']),
  })
  for (const response of responses) {
    if (response.status !== 'fulfilled') continue
    const dataset = z.object({ quotes: z.array(z.unknown()) }).safeParse(response.value)
    for (const value of dataset.data?.quotes ?? []) {
      const q = schema.safeParse(value)
      if (q.success && matchesCanada(q.data.symbol, q.data.exchange))
        hits.set(q.data.symbol, { symbol: q.data.symbol, name: display(q.data) })
    }
  }
  const target = listed ? upper : upper + '.TO'
  if (!hits.has(target) && (listed || upper.length <= 6) && canadianSymbol.safeParse(target).success) {
    const [stock] = await marketBatch([target], true).catch(() => [])
    if (stock) hits.set(target, { symbol: target, name: stock.name })
  }
  if (!hits.size && responses.every((r) => r.status === 'rejected')) throw new Error('Search unavailable')
  function rank({ symbol, name }: Instrument) {
    if (symbol === target) return 0
    if (symbol.split('.')[0] === upper) return 1
    return /\bCDR\b/i.test(name) && name.toUpperCase().startsWith(upper) ? 2 : 3
  }
  return [...hits.values()].sort((a, b) => rank(a) - rank(b)).slice(0, 16)
}

export async function canadaMatches(term: string) {
  const names = new Map((await searchCanada(term)).map((r) => [r.symbol, r.name]))
  if (!names.size) return []
  return (await marketBatch([...names.keys()], true))
    .filter((r) => r.time <= Date.now() + 60000)
    .sort((a, b) => b.volume - a.volume || a.symbol.localeCompare(b.symbol))
    .map((r) =>
      /\bCDR\b/i.test(names.get(r.symbol) ?? '')
        ? { ...r, name: names.get(r.symbol)!, type: 'Stock' as const }
        : r,
    )
}

export async function search(feed: Feed, term: string): Promise<Instrument[]> {
  if (feed === 'practice') return findPractice(term)
  const raw = await request(
    '/v1/finance/search?newsCount=0&quotesCount=20&q=' + encodeURIComponent(term),
    300,
  )
  const row = nameFields.extend({
    symbol: ticker,
    quoteType: z.enum(['EQUITY', 'ETF']),
    exchange: z.enum(exchanges),
  })
  const results = z
    .object({ quotes: z.array(z.unknown()) })
    .parse(raw)
    .quotes.flatMap((item) => {
      const q = row.safeParse(item)
      return q.success ? [{ symbol: q.data.symbol, name: display(q.data) }] : []
    })
  // Company searches may return leveraged funds before (or instead of)
  // the underlying stock. Only promote a match verified by the provider.
  const company = term.trim().toLowerCase().replaceAll(' ', '')
  const symbol = company === 'anthropic' ? 'ANT' : company === 'spacex' ? 'SPCX' : null
  if (symbol && results[0]?.symbol !== symbol) {
    const match =
      results.find((r) => r.symbol === symbol) ?? (await quote('market', symbol, '1D').catch(() => null))
    if (match && match.name.toLowerCase().replaceAll(' ', '').startsWith(company)) {
      return [{ symbol, name: match.name }, ...results.filter((r) => r.symbol !== symbol)].slice(0, 8)
    }
  }
  return results.slice(0, 8)
}

// A replay consumes completed daily closes only. Never append the provider's
// current quote, which can be years ahead of the selected session.
export async function replayHistory(symbol: string, start: string, now: number): Promise<ReplayDay[]> {
  const day = 86400000
  const from = Date.parse(start)
  const until = Math.min(from + 365 * day, Math.floor(now / day) * day)
  if (from >= until) return []
  async function daily(key: string) {
    const path =
      '/v8/finance/chart/' +
      encodeURIComponent(key) +
      '?period1=' +
      from / 1000 +
      '&period2=' +
      until / 1000 +
      '&interval=1d'
    const { meta, timestamp, indicators } = chart.parse(await request(path, 3600)).chart.result[0]
    if (meta.symbol !== key || (key === '^GSPC' ? meta.instrumentType !== 'INDEX' : !supportedStock(meta)))
      throw new Error('Unsupported replay instrument')
    const closes = new Map<number, number>()
    timestamp.forEach((date, i) => {
      const t = Math.floor((date * 1000) / day) * day
      const value = indicators.quote[0].close[i]
      if (t >= from && t < until && value && cents(value) > 0 && cents(value) <= 100000000)
        closes.set(t, cents(value))
    })
    return closes
  }
  const [stock, index] = await Promise.all([daily(symbol), daily('^GSPC')])
  return [...stock]
    .flatMap(([time, price]) => {
      const benchmark = index.get(time)
      return benchmark ? [{ time, price, benchmark }] : []
    })
    .sort((a, b) => a.time - b.time)
}
