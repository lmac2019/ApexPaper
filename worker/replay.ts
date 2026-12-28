import { Hono } from 'hono'
import { z } from 'zod'
import type { Env } from './auth'
import type { Fill, ReplaySession, ReplaySummary } from '../shared'
import { replayHistory, ticker } from './market'

export const replays = new Hono<{ Bindings: Env; Variables: { owner: string } }>()
const create = z.strictObject({ symbol: ticker, start: z.iso.date() })
const move = z.strictObject({
  cursor: z.int().min(0).max(365),
  order: z
    .strictObject({ side: z.enum(['Buy', 'Sell']), shares: z.int().min(1).max(1000000), requestId: z.uuid() })
    .optional(),
})
const summary = 'id,symbol,start,cursor,json_array_length(bars) AS length'
type Row = Omit<ReplaySession, 'bars' | 'trades'> & { bars: string; trades: string }
async function load(db: D1Database, owner: string, id: string): Promise<ReplaySession | null> {
  const row = await db
    .prepare('SELECT ' + summary + ',bars,trades,cash,shares FROM replay_sessions WHERE id=? AND owner=?')
    .bind(id, owner)
    .first<Row>()
  return row && { ...row, bars: JSON.parse(row.bars), trades: JSON.parse(row.trades) }
}

replays.get('/', async (c) => {
  const result = await c.env.DB.prepare(
    'SELECT ' + summary + ' FROM replay_sessions WHERE owner=? ORDER BY created DESC',
  )
    .bind(c.get('owner'))
    .all<ReplaySummary>()
  return c.json(result.results)
})
replays.get('/:id', async (c) => {
  const saved = await load(c.env.DB, c.get('owner'), z.uuid().parse(c.req.param('id')))
  return saved ? c.json(saved) : c.json({ error: 'Replay unavailable.' }, 404)
})
replays.post('/', async (c) => {
  const { symbol, start } = create.parse(await c.req.json())
  const now = Date.now()
  if (Date.parse(start) >= Math.floor(now / 86400000) * 86400000)
    return c.json({ error: 'Choose a past trading date.' }, 400)
  let bars
  try {
    bars = await replayHistory(symbol, start, now)
  } catch {
    return c.json({ error: 'Historical prices unavailable. Check the symbol and date or retry later.' }, 503)
  }
  if (bars.length < 2)
    return c.json({ error: 'Fewer than two shared trading days. Try another start date.' }, 422)
  const id = crypto.randomUUID()
  await c.env.DB.prepare(
    'INSERT INTO replay_sessions(id,owner,symbol,start,created,bars) VALUES(?,?,?,?,?,?)',
  )
    .bind(
      id,
      c.get('owner'),
      symbol,
      new Date(bars[0].time).toISOString().slice(0, 10),
      now,
      JSON.stringify(bars),
    )
    .run()
  return c.json(await load(c.env.DB, c.get('owner'), id), 201)
})
replays.post('/:id', async (c) => {
  const db = c.env.DB,
    owner = c.get('owner'),
    id = z.uuid().parse(c.req.param('id'))
  const { cursor, order } = move.parse(await c.req.json())
  if (!order) {
    // A late pause from another tab must never roll back a trade or a later day.
    const saved = await db
      .prepare(
        'UPDATE replay_sessions SET cursor=max(cursor,?) WHERE id=? AND owner=? AND ?<json_array_length(bars) RETURNING cursor',
      )
      .bind(cursor, id, owner, cursor)
      .first<{ cursor: number }>()
    return saved ? c.json(saved) : c.json({ error: 'Replay or date unavailable.' }, 404)
  }
  const saved = await load(db, owner, id)
  if (!saved) return c.json({ error: 'Replay unavailable.' }, 404)
  const { requestId, side, shares } = order
  const bar = saved.bars[cursor]
  if (!bar) return c.json({ error: 'Date out of range.' }, 400)
  const existing = saved.trades.find((t) => t.requestId === requestId)
  if (existing)
    return existing.side === side && existing.shares === shares && existing.quoteTime === bar.time
      ? c.json(saved)
      : c.json({ error: 'Order ID already used.' }, 409)
  if (cursor < saved.cursor) return c.json({ error: 'Replay advanced. Reopen the session to continue.' }, 409)
  const delta = side === 'Buy' ? shares : -shares
  const cash = saved.cash - delta * bar.price
  const held = saved.shares + delta
  if (cash < 0 || held < 0 || !Number.isSafeInteger(cash))
    return c.json({ error: 'Insufficient cash or shares for this replay.' }, 409)
  const fill: Fill = {
    requestId,
    symbol: saved.symbol,
    side,
    shares,
    price: bar.price,
    quoteTime: bar.time,
    created: Date.now(),
  }
  // Compare the trade count and date inside the same write as the fill.
  // The client never supplies prices, balances or calculated returns.
  const result = await db
    .prepare(
      `
    UPDATE replay_sessions SET cash=?,shares=?,cursor=?,trades=json_insert(trades,'$[#]',json(?))
    WHERE id=? AND owner=? AND cursor<=? AND json_array_length(trades)=?`,
    )
    .bind(cash, held, cursor, JSON.stringify(fill), id, owner, cursor, saved.trades.length)
    .run()
  if (!result.meta.changes)
    return c.json({ error: 'Replay changed in another tab. Reopen it before trading.' }, 409)
  return c.json({ ...saved, cash, shares: held, cursor, trades: [...saved.trades, fill] }, 201)
})
