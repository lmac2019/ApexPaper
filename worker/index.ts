import { resetAccount } from './reset'
import { series, seriesInput } from './series'
import { canadianSources, discoverCanada } from './canada'
import { canadianSymbol, latestListings, searchCanada, canadaMatches } from './market'
import { cadRoutes, readQuote } from './cad'
import { issuerFacts } from './facts'
import { rates } from './rates'
import { fundHistory, processIncome } from './funds'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { auth, type Env } from './auth'
import { publicHistory, preferences, rankings, saveProfile, settings } from './profiles'
import { listOrders, orders, processMarketOrders } from './orders'
import { replays } from './replay'
import { hasPracticeSymbol } from './practice'
import { discover, mostActive, performanceHistory, quote, search, ticker, chartSymbol } from './market'
import { batchSize, initialCash, periods, type Fill, type Feed, type Position } from '../shared'

async function isMonitor(db: D1Database, id: string) {
  return !!(await db.prepare('SELECT 1 FROM monitors WHERE owner=?').bind(id).first())
}
const app = new Hono<{ Bindings: Env; Variables: { owner: string; feed: Feed } }>().basePath('/api')
app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: 'Request rejected.' }, err.status)
  if (err instanceof SyntaxError || err instanceof z.ZodError)
    return c.json({ error: 'Check the request and try again.' }, 400)
  console.error('Request failure', c.req.path, err.name)
  return c.json({ error: 'Server error. Please try again.' }, 500)
})
app.use('*', bodyLimit({ maxSize: 16384 }))
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  const origin = new URL(c.req.url).origin
  if (
    !['GET', 'HEAD'].includes(c.req.method) &&
    (c.req.header('Origin') !== origin || c.req.header('Content-Type')?.split(';')[0] !== 'application/json')
  ) {
    return c.json({ error: 'Same-origin JSON requests only.' }, 403)
  }
  c.set('feed', z.enum(['practice', 'market']).parse(c.req.query('feed') ?? 'market'))
  await next()
})
app.on(['GET', 'POST'], '/auth/*', (c) => auth(c.env, new URL(c.req.url).origin).handler(c.req.raw))

app.post('/visit', async (c) => {
  const { browser } = z.object({ browser: z.uuid() }).parse(await c.req.json())
  // Just a random app-local ID. No analytics fingerprint, location or IP field.
  await c.env.DB.prepare(
    "INSERT INTO visits(day,browser) VALUES(date('now'),?) ON CONFLICT(day,browser) DO UPDATE SET loads=loads+1",
  )
    .bind(browser)
    .run()
  return c.json({ ok: true })
})
async function marketResult<T>(fn: () => Promise<T>) {
  try {
    return Response.json(await fn(), { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    if (err instanceof Error) console.warn('Market request failed', err.name)
    return Response.json(
      { error: 'Prices unavailable. Try again later or use the separate practice feed.' },
      { status: 503 },
    )
  }
}
app.get('/rankings/:key/trades', async (c) => {
  const key = z.uuid().parse(c.req.param('key'))
  const page = z.coerce
    .number()
    .int()
    .min(0)
    .max(100000)
    .parse(c.req.query('page') ?? 0)
  return c.json(await publicHistory(c.env.DB, key, page))
})
app.get('/rankings', async (c) => c.json(await rankings(c.env.DB)))
app.get('/discover', (c) => {
  const page = z.coerce.number().int().min(0).max(99).parse(c.req.query('page'))
  const session = z.coerce.number().int().positive().parse(c.req.query('session'))
  return marketResult(() => discover(page, session))
})
app.get('/series', (c) => {
  const input = seriesInput.parse(c.req.query())
  return marketResult(() => series(input))
})
app.get('/active', (c) => marketResult(() => mostActive(c.get('feed'))))
app.get('/performance', (c) => {
  const symbols = z.array(ticker).min(1).max(batchSize).parse(c.req.query('symbols')?.split(','))
  const asOf = z.coerce
    .number()
    .int()
    .positive()
    .max(Date.now() + 60000)
    .parse(c.req.query('asOf'))
  return marketResult(() => performanceHistory(c.get('feed'), [...new Set(symbols)], asOf))
})
app.get('/issuer', (c) => {
  const id = ticker.parse(c.req.query('symbol'))
  return marketResult(() => issuerFacts(id))
})
app.get('/rates', () => marketResult(rates))
app.get('/fund', (c) => {
  const symbol = ticker.parse(c.req.query('symbol'))
  return marketResult(() => fundHistory(symbol))
})
app.get('/quote', (c) => {
  const symbol = chartSymbol.parse(c.req.query('symbol'))
  const period = z.enum(periods).parse(c.req.query('period') ?? '1D')
  if (c.get('feed') === 'practice' && !hasPracticeSymbol(symbol))
    return c.json(
      { error: 'This symbol is outside the Practice list. Switch to Market data to look it up.' },
      404,
    )
  return marketResult(() => quote(c.get('feed'), symbol, period))
})
app.get('/search', (c) => {
  const term = z.string().trim().min(1).max(60).parse(c.req.query('q'))
  return marketResult(() => search(c.get('feed'), term))
})
app.get('/cad/active', () => marketResult(() => latestListings(canadianSources())))
app.get('/cad/discover', (c) => {
  const page = z.coerce.number().int().min(0).max(5499).parse(c.req.query('page'))
  const session = z.coerce.number().int().positive().parse(c.req.query('session'))
  return marketResult(() => discoverCanada(page, session))
})
app.get('/cad/performance', (c) => {
  const symbols = z.array(canadianSymbol).min(1).max(batchSize).parse(c.req.query('symbols')?.split(','))
  const asOf = z.coerce
    .number()
    .int()
    .positive()
    .max(Date.now() + 60000)
    .parse(c.req.query('asOf'))
  return marketResult(() => performanceHistory('market', symbols, asOf))
})
app.get('/cad/search', (c) => {
  const term = z.string().trim().min(1).max(60).parse(c.req.query('q'))
  return marketResult(() => searchCanada(term))
})
app.get('/cad/matches', (c) => {
  const term = z.string().trim().min(1).max(60).parse(c.req.query('q'))
  return marketResult(() => canadaMatches(term))
})
app.get('/cad/quote', (c) => {
  const symbol = z.union([canadianSymbol, ticker]).parse(c.req.query('symbol'))
  const period = z.enum(periods).default('1D').parse(c.req.query('period'))
  return marketResult(() => readQuote(symbol, false, period))
})
app.use('*', async (c, next) => {
  const session = await auth(c.env, new URL(c.req.url).origin).api.getSession({ headers: c.req.raw.headers })
  const user = session?.user
  if (c.req.path === '/api/me' && c.req.method === 'GET') {
    if (user)
      await c.env.DB.prepare("INSERT OR IGNORE INTO activity(day,owner) VALUES(date('now'),?)")
        .bind(user.id)
        .run()
    return c.json({
      user: user ? { id: user.id, name: user.name, email: user.email } : null,
      ...(user ? await preferences(c.env.DB, user.id) : { language: 'en', published: false }),
      hasCad:
        !!user &&
        !!(await c.env.DB.prepare('SELECT 1 FROM cad_accounts WHERE owner=?').bind(user.id).first()),
      admin: !!user && (await isMonitor(c.env.DB, user.id)),
      github: !!(c.env.GITHUB_CLIENT_ID && c.env.GITHUB_CLIENT_SECRET),
      defaultFeed: c.env.DEFAULT_FEED === 'practice' ? 'practice' : 'market',
    })
  }
  if (!user) return c.json({ error: 'Please sign in again.' }, 401)
  c.set('owner', user.id)
  return next()
})

app.route('/cad', cadRoutes())
app.route('/replays', replays)
app.route('/orders', orders)

app.post('/reset', async (c) => {
  const { account } = z
    .strictObject({
      account: z.enum(['market', 'practice', 'cad']),
      confirm: z.literal('RESET'),
    })
    .parse(await c.req.json())
  await resetAccount(c.env.DB, c.get('owner'), account)
  return c.json({ ok: true })
})

app.post('/profile', async (c) => {
  const parsed = settings.safeParse(await c.req.json())
  if (!parsed.success)
    return c.json({ error: 'Choose a valid name and language. Public names cannot contain @.' }, 400)
  await saveProfile(c.env.DB, c.get('owner'), parsed.data)
  return c.json(parsed.data)
})

app.post('/reinvest', async (c) => {
  if (c.get('feed') !== 'market') return c.json({ error: 'ETF income requires the Market account.' }, 400)
  const { enabled } = z.strictObject({ enabled: z.boolean() }).parse(await c.req.json())
  await c.env.DB.prepare(
    "INSERT INTO wallets(owner,feed,reinvest) VALUES(?,'market',?) ON CONFLICT(owner,feed) DO UPDATE SET reinvest=excluded.reinvest",
  )
    .bind(c.get('owner'), Number(enabled))
    .run()
  return c.json({ ok: true })
})
app.get('/portfolio', async (c) => {
  const owner = c.get('owner'),
    feed = c.get('feed'),
    db = c.env.DB
  const [wallet, positions, trades, favorites, scheduled, credits] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT cash,reinvest FROM balances WHERE owner=? AND feed=?').bind(owner, feed),
    db
      .prepare('SELECT symbol,shares,basis FROM holdings WHERE owner=? AND feed=? ORDER BY symbol')
      .bind(owner, feed),
    db
      .prepare(
        'SELECT requestId,symbol,side,shares,price,quoteTime,created,short FROM trades WHERE owner=? AND feed=? ORDER BY id DESC',
      )
      .bind(owner, feed),
    db
      .prepare(
        "SELECT symbol FROM favorites WHERE owner=? AND symbol NOT LIKE '%.%' AND symbol NOT LIKE 'USD:%' ORDER BY symbol",
      )
      .bind(owner),
    ...(feed === 'market'
      ? [
          listOrders(db, owner),
          db
            .prepare(
              'SELECT symbol,exDate,credited,amount,shares,reinvested FROM income WHERE owner=? ORDER BY credited DESC',
            )
            .bind(owner),
        ]
      : []),
  ])
  return c.json({
    income: credits?.results,
    reinvest: !!wallet.results[0]?.reinvest,
    orders: scheduled?.results.map(({ reservedCash, ...order }) =>
      reservedCash ? { ...order, reservedCash } : order,
    ),
    cash: wallet.results[0]?.cash ?? initialCash,
    positions: positions.results as Position[],
    trades: trades.results.map(({ short, ...fill }) => (short ? { ...fill, short: true } : fill)),
    favorites: favorites.results.map((f) => f.symbol),
  })
})
app.post('/favorite', async (c) => {
  const { symbol, save } = z.strictObject({ symbol: ticker, save: z.boolean() }).parse(await c.req.json())
  const sql = save
    ? 'INSERT OR IGNORE INTO favorites(owner,symbol) VALUES(?,?)'
    : 'DELETE FROM favorites WHERE owner=? AND symbol=?'
  await c.env.DB.prepare(sql).bind(c.get('owner'), symbol).run()
  return c.json({ ok: true })
})
const order = z.strictObject({
  short: z.boolean().default(false),
  symbol: ticker,
  side: z.enum(['Buy', 'Sell']),
  shares: z.int().min(1).max(1000000),
  requestId: z.uuid(),
  estimate: z.int().min(1).max(100000000),
})
app.post('/order', async (c) => {
  const owner = c.get('owner'),
    feed = c.get('feed'),
    db = c.env.DB
  const { requestId, symbol, side, shares, estimate, short } = order.parse(await c.req.json())
  const lookup = () =>
    db
      .prepare(
        'SELECT requestId,symbol,side,shares,price,quoteTime,created,short FROM trades WHERE owner=? AND feed=? AND requestId=?',
      )
      .bind(owner, feed, requestId)
      .first<Fill>()
  const replay = (f: Fill) =>
    !!f.short === short && f.symbol === symbol && f.side === side && f.shares === shares
      ? c.json({ ...f, short: short || undefined })
      : c.json({ error: 'Order ID already used.' }, 409)
  const prior = await lookup()
  if (prior) return replay(prior)
  let q
  try {
    q = await quote(feed, symbol, '1D', true)
  } catch {
    return c.json({ error: 'Could not verify price. No trade placed.' }, 503)
  }
  if (!q.eligible)
    return c.json(
      {
        error:
          short && q.marketState === 'closed'
            ? 'Market closed. Short and cover require an open session.'
            : q.reason,
      },
      409,
    )
  if (Math.abs(q.price - estimate) * 100 > estimate)
    return c.json({ error: 'Price moved more than 1%. Refresh and review again.' }, 409)
  const fill: Fill = {
    ...(short ? { short } : {}),
    requestId,
    symbol,
    side,
    shares,
    price: q.price,
    quoteTime: q.time,
    created: Date.now(),
  }
  try {
    await db
      .prepare(
        'INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created,short) VALUES(?,?,?,?,?,?,?,?,?,?)',
      )
      .bind(owner, feed, requestId, symbol, side, shares, q.price, q.time, fill.created, Number(short))
      .run()
  } catch (err) {
    const stored = await lookup()
    if (stored) return replay(stored)
    if (/Conflicting position/.test(String(err)))
      return c.json(
        { error: 'Close the opposite position and cancel pending orders for this symbol first.' },
        409,
      )
    if (/Insufficient (cash|shares)/i.test(String(err)))
      return c.json({ error: 'Insufficient cash or shares. Review your position.' }, 409)
    throw err
  }
  return c.json(fill, 201)
})

app.get('/usage', async (c) => {
  if (!(await isMonitor(c.env.DB, c.get('owner')))) return c.json({ error: 'Owner access only.' }, 403)
  const db = c.env.DB
  const registered = await db.prepare('SELECT count(*) AS n FROM user').first<number>('n')
  const stats = await db.batch(
    [1, 7, 30].map((days) =>
      db
        .prepare(
          `
  SELECT ? AS days, count(DISTINCT browser) AS browsers, coalesce(sum(loads),0) AS loads,
    (SELECT count(DISTINCT owner) FROM activity WHERE day>=date('now',?2)) AS users,
    (SELECT count(*) FROM trades WHERE created>=unixepoch(date('now',?2))*1000) AS trades
  FROM visits WHERE day>=date('now',?2)`,
        )
        .bind(days, '-' + (days - 1) + ' days'),
    ),
  )
  return c.json({ registered, periods: stats.map((s) => s.results[0]) })
})
app.notFound((c) => c.json({ error: 'Unknown endpoint.' }, 404))
export default {
  fetch: app.fetch,
  async scheduled(_controller, env) {
    await processMarketOrders(env.DB)
    await processIncome(env.DB)
  },
} satisfies ExportedHandler<Env>
