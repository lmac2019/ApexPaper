import { Hono } from 'hono'
import { z } from 'zod'
import type { Env } from './auth'
import { canadianSymbol, ticker, matchesCanada, quote as marketQuote } from './market'
import { cadStart, cadLedger, settleUsd, usListing, type CadFill, type CadBook } from '../cad'
import { fxTable, sessionRates } from './fx'

import { periods, type Period } from '../shared'
export async function readQuote(symbol: string, fresh = false, period: Period = '1D') {
  const us = usListing(symbol)
  const quote = await marketQuote(us ? 'market' : 'cad', symbol, period, fresh)
  if (quote.marketState === 'closed') quote.reason = 'Market closed.'
  if (us) {
    try {
      quote.fx = sessionRates(await fxTable(), quote.time)
    } catch {
      quote.eligible = false
      quote.reason = 'USD/CAD rate unavailable. Try again later.'
    }
  }
  return quote
}
// M33 account summaries are bounded. Computing fees and positions in SQL
// keeps trade reviews independent of the size of the full history response.
async function summary(db: D1Database, owner: string) {
  const [account, recent, positions] = await db.batch([
    db
      .prepare(
        'SELECT IFNULL((SELECT SUM(fee) FROM cad_fills WHERE owner=?),0) fees FROM cad_accounts WHERE owner=?',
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
  const history = recent.results as Omit<CadFill, 'requestId' | 'quoteTime'>[]
  return {
    cash: history[0]?.cash ?? cadStart,
    version: history[0]?.id ?? 0,
    fees: Number((account.results[0] as { fees: number }).fees),
    holdings: positions.results as { symbol: string; shares: number }[],
    history,
  }
}

async function book(db: D1Database, owner: string): Promise<CadBook | null> {
  const [account, history, favorites] = await db.batch([
    db.prepare('SELECT 1 FROM cad_accounts WHERE owner=?').bind(owner),
    db
      .prepare(
        'SELECT id,requestId,quoteTime,symbol,quantity,price,fee,cash,created FROM cad_fills WHERE owner=? ORDER BY id',
      )
      .bind(owner),
    db
      .prepare(
        "SELECT symbol FROM favorites WHERE owner=? AND (symbol LIKE '%.%' OR symbol LIKE 'USD:%') ORDER BY symbol",
      )
      .bind(owner),
  ])
  if (!account.results.length) return null
  return cadLedger(
    history.results as CadFill[],
    (favorites.results as { symbol: string }[]).map((row) => row.symbol.replace(/^USD:/, '')),
  )
}
const listing = z.union([canadianSymbol, ticker])
const order = z
  .object({
    symbol: listing,
    requestId: z.uuid(),
    version: z.int().nonnegative(),
    quantity: z
      .int()
      .min(-1000000)
      .max(1000000)
      .refine((n) => n !== 0),
    price: z.int().positive().max(100000000),
    rate: z.int().min(5000).max(30000).optional(),
  })
  .strict()

export function cadRoutes(load = readQuote) {
  const app = new Hono<{ Bindings: Env; Variables: { owner: string } }>()
  app.get('/', async (c) => c.json({ account: await summary(c.env.DB, c.get('owner')) }))
  app.get('/ledger', async (c) => c.json({ account: await book(c.env.DB, c.get('owner')) }))
  app.post('/open', async (c) => {
    await c.env.DB.prepare('INSERT INTO cad_accounts(owner,opened) VALUES(?,?) ON CONFLICT(owner) DO NOTHING')
      .bind(c.get('owner'), Date.now())
      .run()
    return c.json({ ok: true })
  })
  app.get('/portfolio', async (c) => {
    const b = await book(c.env.DB, c.get('owner'))
    if (!b) return c.json({ error: 'Open your CAD account first.' }, 409)
    const { version, cash, holdings: positions, favorites, history } = b
    const trades = history.map(
      ({ symbol, price, created, requestId, quoteTime, settled, fee, quantity }) => ({
        symbol,
        price,
        created,
        requestId,
        quoteTime,
        settled,
        fee,
        shares: Math.abs(quantity),
        side: quantity > 0 ? 'Buy' : 'Sell',
      }),
    )
    return c.json({ version, cash, positions, trades, favorites })
  })
  app.post('/favorite', async (c) => {
    const { symbol, save } = z.strictObject({ symbol: listing, save: z.boolean() }).parse(await c.req.json())
    const sql = save
      ? 'INSERT OR IGNORE INTO favorites(owner,symbol) SELECT owner,? FROM cad_accounts WHERE owner=?'
      : 'DELETE FROM favorites WHERE symbol=? AND owner=?'
    await c.env.DB.prepare(sql)
      .bind(usListing(symbol) ? 'USD:' + symbol : symbol, c.get('owner'))
      .run()
    return c.json({ ok: true })
  })
  app.post('/trade', async (c) => {
    const o = order.parse(await c.req.json()),
      db = c.env.DB,
      owner = c.get('owner')
    const b = await summary(db, owner)
    if (!b) return c.json({ error: 'Open your CAD account first.' }, 409)
    const prior = await db
      .prepare('SELECT id FROM cad_fills WHERE owner=? AND requestId=?')
      .bind(owner, o.requestId)
      .first()
    if (prior) return c.json({ ok: true })
    if (b.version !== o.version) return c.json({ error: 'Account changed. Refresh and review.' }, 409)
    const held = b.holdings.find((p) => p.symbol === o.symbol)?.shares ?? 0
    const us = usListing(o.symbol)
    const amount = Math.abs(o.quantity) * o.price
    if (held + o.quantity < 0 || (us ? !o.rate || amount > 10_000_000_000 : o.rate !== undefined))
      return c.json({ error: 'Invalid shares or exchange rate. Review again.' }, 409)
    const q = await load(o.symbol, true).catch(() => null)
    if (
      !q?.eligible ||
      q.symbol !== o.symbol ||
      q.price !== o.price ||
      (us
        ? q.currency !== 'USD' || !q.fx || q.fx.rate !== o.rate
        : q.currency !== 'CAD' || !matchesCanada(o.symbol, q.exchange))
    )
      return c.json({ error: 'Market closed, quote stale or price or FX changed. Review again.' }, 409)
    const { fee, total } = us ? settleUsd(amount, q.fx!.rate, o.quantity < 0) : { fee: 0, total: amount }
    const cash = b.cash + (o.quantity > 0 ? -total : total)
    if (cash < 0 || !Number.isSafeInteger(cash)) return c.json({ error: 'Insufficient cash or shares.' }, 409)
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
        fee,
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
