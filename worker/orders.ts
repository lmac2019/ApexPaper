import { Hono } from 'hono'
import { z } from 'zod'
import type { Env } from './auth'
import { quote, ticker } from './market'
import { initialCash, triggerPrice, type Feed, type MarketOrder, type Quote } from '../shared'

const price = z.int().min(1).max(100000000)
const direction = z.enum(['above', 'below'])
const schema = z.strictObject({
  id: z.uuid(),
  symbol: ticker,
  side: z.enum(['Buy', 'Sell']),
  shares: z.int().min(1).max(1000000),
  condition: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('open') }),
    z.strictObject({ kind: z.literal('price'), direction, target: price }),
    z.strictObject({
      kind: z.literal('percent'),
      direction,
      reference: z.enum(['last', 'cost']),
      base: price,
      bps: z.int().min(1).max(1000000),
    }),
  ]),
})

const columns =
  'id,symbol,side,shares,kind,direction,target,reference,base,bps,status,created,checked,resolved,observedPrice,quoteTime'
export function listOrders(db: D1Database, owner: string) {
  return db
    .prepare(
      `SELECT ${columns}, CASE WHEN status='pending' THEN reservedCash ELSE 0 END AS reservedCash FROM market_orders WHERE owner=? ORDER BY created DESC`,
    )
    .bind(owner)
}

export const orders = new Hono<{ Bindings: Env; Variables: { owner: string; feed: Feed } }>()
orders.use('*', async (c, next) => {
  if (c.get('feed') !== 'market')
    return c.json({ error: 'Scheduled orders require the Market account.' }, 400)
  return next()
})
orders.post('/', async (c) => {
  const owner = c.get('owner'),
    db = c.env.DB
  const { id, symbol, side, shares, condition } = schema.parse(await c.req.json())
  const target = triggerPrice(condition)
  if (target !== null && !price.safeParse(target).success)
    return c.json({ error: 'Choose a trigger between $0.01 and $1,000,000.' }, 400)
  const dir = condition.kind === 'open' ? null : condition.direction
  const { base, bps, reference } =
    condition.kind === 'percent' ? condition : { base: null, bps: null, reference: null }
  const lookup = () =>
    db
      .prepare('SELECT ' + columns + ' FROM market_orders WHERE owner=? AND id=?')
      .bind(owner, id)
      .first<MarketOrder>()
  const existing = (row: MarketOrder) =>
    row.symbol === symbol &&
    row.side === side &&
    row.shares === shares &&
    row.kind === condition.kind &&
    row.target === target &&
    row.direction === dir &&
    row.base === base &&
    row.bps === bps &&
    row.reference === reference
      ? c.json(row)
      : c.json({ error: 'This order ID is already in use.' }, 409)
  const prior = await lookup()
  if (prior) return existing(prior)
  let q: Quote
  try {
    q = await quote('market', symbol, '1D', true)
  } catch {
    return c.json({ error: 'Could not verify the market quote. No order saved.' }, 503)
  }
  if (!q.eligible && q.marketState !== 'closed') return c.json({ error: q.reason }, 409)
  if (condition.kind === 'open' && q.marketState !== 'closed')
    return c.json({ error: 'Market is open. Refresh to review an immediate order.' }, 409)

  const balances = await db
    .prepare(
      `
    SELECT
      coalesce((SELECT shares FROM positions WHERE owner=?1 AND symbol=?2 AND feed='market'),0) AS owned,
      (SELECT basis FROM positions WHERE owner=?1 AND symbol=?2 AND feed='market') AS basis
  `,
    )
    .bind(owner, symbol)
    .first<{ owned: number; basis: number | null }>()
  if (!balances) throw new Error('Missing balance')
  const { owned, basis } = balances
  if (reference) {
    // Lock the price the user actually reviewed. A small tick during
    // confirmation should not change the target or require another review.
    const cost = owned && basis ? Math.round(basis / owned) : null
    if (reference === 'last' ? !base || Math.abs(base - q.price) * 100 > base : base !== cost)
      return c.json({ error: 'Reference price changed. Close this review and check the new trigger.' }, 409)
  }
  if (side === 'Sell' && shares > owned)
    return c.json({ error: 'Insufficient cash or shares for this order.' }, 409)
  const created = Date.now()
  const reserved = side === 'Buy' ? shares * (target ?? q.price) : 0
  // Check and acquire buying power in one write, even across concurrent tabs.
  // The server's quote or validated trigger fixes the hold until resolution.
  const row = await db
    .prepare(
      `
    INSERT INTO market_orders(owner,id,symbol,side,shares,kind,direction,target,reference,base,bps,created,reservedCash)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13
    WHERE NOT EXISTS(SELECT 1 FROM shorts WHERE owner=?1 AND feed='market' AND symbol=?3)
    AND (?4='Sell' OR ?13 + (
      SELECT coalesce(sum(reservedCash),0) FROM market_orders
      WHERE owner=?1 AND status='pending' AND side='Buy'
    ) <= coalesce((SELECT available FROM balances WHERE owner=?1 AND feed='market'),?14))
    ON CONFLICT(owner,id) DO NOTHING RETURNING ${columns}
  `,
    )
    .bind(
      owner,
      id,
      symbol,
      side,
      shares,
      condition.kind,
      dir,
      target,
      reference,
      base,
      bps,
      created,
      reserved,
      initialCash,
    )
    .first<MarketOrder>()
  if (row) return c.json(row, 201)
  const duplicate = await lookup()
  if (duplicate) return existing(duplicate)
  return c.json({ error: 'Insufficient buying power. Cancel a pending buy or reduce the quantity.' }, 409)
})

orders.post('/:id/cancel', async (c) => {
  const id = z.uuid().parse(c.req.param('id')),
    owner = c.get('owner')
  const result = await c.env.DB.prepare(
    `
    UPDATE market_orders SET status='cancelled',resolved=?
    WHERE owner=? AND id=? AND status='pending'
  `,
  )
    .bind(Date.now(), owner, id)
    .run()
  if (result.meta.changes) return c.json({ ok: true })
  const prior = await c.env.DB.prepare('SELECT status FROM market_orders WHERE owner=? AND id=?')
    .bind(owner, id)
    .first<MarketOrder>()
  if (!prior) return c.json({ error: 'Order unavailable.' }, 404)
  if (prior.status === 'cancelled') return c.json({ ok: true })
  return c.json({ error: 'This order is already ' + prior.status + '.' }, 409)
})

const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
export function regularWindow(now: number) {
  const parts = Object.fromEntries(eastern.formatToParts(now).map((p) => [p.type, p.value]))
  const minute = Number(parts.hour) * 60 + Number(parts.minute)
  return !['Sun', 'Sat'].includes(parts.weekday) && minute >= 570 && minute < 960
}

type Due = Pick<MarketOrder, 'id' | 'symbol' | 'direction' | 'target' | 'created'> & { owner: string }

// One statement per order. Settlement and the final status commit together.
// A concurrent cancel or a previous scheduled run leaves zero matching rows.
function evaluate(db: D1Database, o: Due, q: Quote | undefined, now: number) {
  const fresh =
    q?.eligible &&
    q.marketState === 'open' &&
    q.symbol === o.symbol &&
    q.sessionEnd &&
    now < q.sessionEnd &&
    q.time >= o.created &&
    q.time <= now &&
    now - q.time <= 120000
  if (!fresh || !q)
    return db
      .prepare(
        "UPDATE market_orders SET checked=?,observedPrice=NULL,quoteTime=NULL WHERE owner=? AND id=? AND status='pending'",
      )
      .bind(now, o.owner, o.id)
  const hit = o.target === null || (o.direction === 'above' ? q.price >= o.target : q.price <= o.target)
  if (!hit)
    return db
      .prepare(
        "UPDATE market_orders SET checked=?,observedPrice=?,quoteTime=? WHERE owner=? AND id=? AND status='pending'",
      )
      .bind(now, q.price, q.time, o.owner, o.id)
  return db
    .prepare(
      `
    UPDATE market_orders SET checked=?1,resolved=?1,observedPrice=?2,quoteTime=?3,
      status=CASE
        WHEN side='Buy' AND shares*?2 + (
          SELECT coalesce(sum(reservedCash),0) FROM market_orders
          WHERE owner=?4 AND status='pending' AND side='Buy' AND id<>?5
        ) > coalesce((SELECT available FROM balances WHERE owner=?4 AND feed='market'),?6) THEN 'rejected'
        WHEN side='Sell' AND shares>coalesce((SELECT shares FROM positions WHERE owner=?4 AND feed='market' AND symbol=market_orders.symbol),0) THEN 'rejected'
        ELSE 'filled' END
    WHERE owner=?4 AND id=?5 AND status='pending'
  `,
    )
    .bind(now, q.price, q.time, o.owner, o.id, initialCash)
}

export async function processMarketOrders(db: D1Database) {
  if (!regularWindow(Date.now())) return
  // Bound each invocation for Workers Free. Oldest checks get priority next time.
  const { results } = await db
    .prepare(
      `
    SELECT owner,id,symbol,direction,target,created FROM market_orders
    WHERE status='pending' ORDER BY checked,created,rowid LIMIT 20
  `,
    )
    .all<Due>()
  if (!results.length) return
  const prices = new Map<string, Quote>()
  await Promise.all(
    [...new Set(results.map((o) => o.symbol))].map(async (symbol) => {
      try {
        prices.set(symbol, await quote('market', symbol, '1D', true))
      } catch {
        console.warn('Scheduled quote unavailable')
      }
    }),
  )
  const now = Date.now()
  if (!regularWindow(now)) return
  await db.batch(results.map((o) => evaluate(db, o, prices.get(o.symbol), now)))
}
