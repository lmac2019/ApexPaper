import { Hono } from 'hono'
import { z } from 'zod'
import type { Env } from './auth'
import { canadianSymbol, request, parseQuote, search } from './market'
import { cadStart, type CadFill, type CadBook } from '../cad'
import type { Quote } from '../shared'

async function readQuote(symbol: string, fresh = false) {
  const raw = await request('/v8/finance/chart/' + symbol + '?range=1d&interval=5m', fresh ? 0 : 10)
  return parseQuote(raw, symbol, Date.now(), false, true)
}
async function book(db: D1Database, owner: string): Promise<CadBook | null> {
  const [account, history, positions] = await db.batch([
    db
      .prepare(
        'SELECT opened, IFNULL((SELECT SUM(fee) FROM cad_fills WHERE owner=?),0) fees FROM cad_accounts WHERE owner=?',
      )
      .bind(owner, owner),
    db
      .prepare(
        'SELECT id,symbol,quantity,price,fee,cash,created FROM cad_fills WHERE owner=? ORDER BY id DESC LIMIT 50',
      )
      .bind(owner),
    db
      .prepare(
        'SELECT symbol,SUM(quantity) shares FROM cad_fills WHERE owner=? GROUP BY symbol HAVING SUM(quantity)>0',
      )
      .bind(owner),
  ])
  if (!account.results.length) return null
  const fills = history.results as CadFill[]
  return {
    cash: fills[0]?.cash ?? cadStart,
    version: fills[0]?.id ?? 0,
    fees: Number((account.results[0] as { fees: number }).fees),
    holdings: positions.results as CadBook['holdings'],
    history: fills,
  }
}
const order = z
  .object({
    symbol: canadianSymbol,
    requestId: z.uuid(),
    version: z.int().nonnegative(),
    quantity: z
      .int()
      .min(-1000000)
      .max(1000000)
      .refine((n) => n !== 0),
    price: z.int().positive().max(100000000),
    fee: z.int().min(0).max(100000),
  })
  .strict()

export function cadRoutes(load = readQuote) {
  const app = new Hono<{ Bindings: Env; Variables: { owner: string } }>()
  app.get('/', async (c) => c.json({ account: await book(c.env.DB, c.get('owner')) }))
  app.post('/open', async (c) => {
    await c.env.DB.prepare('INSERT INTO cad_accounts(owner,opened) VALUES(?,?) ON CONFLICT(owner) DO NOTHING')
      .bind(c.get('owner'), Date.now())
      .run()
    return c.json({ ok: true })
  })
  app.get('/search', async (c) =>
    c.json(await search('market', z.string().trim().min(1).max(60).parse(c.req.query('q')), true)),
  )
  app.get('/quote', async (c) => {
    const q = await load(canadianSymbol.parse(c.req.query('symbol'))).catch(() => null)
    return q ? c.json(q) : c.json({ error: 'TSX quote unavailable.' }, 503)
  })
  app.post('/trade', async (c) => {
    const o = order.parse(await c.req.json()),
      db = c.env.DB,
      owner = c.get('owner')
    const b = await book(db, owner)
    if (!b) return c.json({ error: 'Open your CAD account first.' }, 409)
    const prior = await db
      .prepare('SELECT id FROM cad_fills WHERE owner=? AND requestId=?')
      .bind(owner, o.requestId)
      .first()
    if (prior) return c.json({ ok: true })
    if (b.version !== o.version) return c.json({ error: 'Account changed. Refresh and review.' }, 409)
    const held = b.holdings.find((p) => p.symbol === o.symbol)?.shares ?? 0
    const cash = b.cash - o.quantity * o.price - o.fee
    if (cash < 0 || held + o.quantity < 0) return c.json({ error: 'Insufficient cash or shares.' }, 409)
    const q = await load(o.symbol, true).catch(() => null)
    if (
      !q?.eligible ||
      q.currency !== 'CAD' ||
      q.exchange !== 'TOR' ||
      q.symbol !== o.symbol ||
      q.price !== o.price
    )
      return c.json({ error: 'Market closed, quote stale or price changed. Refresh and review.' }, 409)
    // The latest fill ID is the account version. Only one concurrent review can commit.
    const result = await db
      .prepare(
        `INSERT INTO cad_fills(owner,requestId,symbol,quantity,price,fee,cash,quoteTime,created)
 SELECT ?,?,?,?,?,?,?,?,? WHERE IFNULL((SELECT MAX(id) FROM cad_fills WHERE owner=?),0)=?`,
      )
      .bind(
        owner,
        o.requestId,
        o.symbol,
        o.quantity,
        o.price,
        o.fee,
        cash,
        q.time,
        Date.now(),
        owner,
        b.version,
      )
      .run()
    return result.meta.changes
      ? c.json({ ok: true })
      : c.json({ error: 'Account changed. Refresh and review.' }, 409)
  })
  return app
}
