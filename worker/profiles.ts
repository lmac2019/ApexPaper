import { z } from 'zod'
import {
  batchSize,
  initialCash,
  type Language,
  type PublicTrade,
  type MarketOrder,
  type PublicRule,
  type Ranking,
} from '../shared'
import { marketBatch } from './market'

export const settings = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[^\p{Cc}\p{Cf}]+$/u),
    language: z.enum(['en', 'zh-CN']),
    published: z.boolean(),
    shareHistory: z.boolean().optional(),
    shareResults: z.boolean().optional(),
    shareValue: z.literal(true).optional(),
  })
  .refine((p) => !p.published || (p.shareValue && !p.name.includes('@')))

export async function preferences(db: D1Database, owner: string) {
  const row = await db
    .prepare(
      'SELECT language, shareResults, historyKey IS NOT NULL AS shareHistory, CASE WHEN shareValue=1 THEN publicName END AS publicName FROM profile_settings WHERE owner=?',
    )
    .bind(owner)
    .first<{ language: Language; shareHistory: number; shareResults: number; publicName: string | null }>()
  return {
    language: row?.language ?? 'en',
    published: !!row?.publicName,
    shareResults: !!row?.publicName && !!row.shareHistory && !!row.shareResults,
    shareHistory: !!row?.publicName && !!row.shareHistory,
  }
}

export async function saveProfile(
  db: D1Database,
  owner: string,
  { name, language, published, shareHistory, shareResults }: z.infer<typeof settings>,
) {
  await db.batch([
    db.prepare('UPDATE user SET name=?, updatedAt=? WHERE id=?').bind(name, Date.now(), owner),
    db
      .prepare(
        `INSERT INTO profile_settings(owner,language,publicName,shareValue,historyKey,shareResults) VALUES(?,?,?,?,?,?)
      ON CONFLICT(owner) DO UPDATE SET shareResults=excluded.shareResults,language=excluded.language,publicName=excluded.publicName,shareValue=excluded.shareValue,historyKey=CASE WHEN excluded.historyKey IS NOT NULL THEN COALESCE(profile_settings.historyKey,excluded.historyKey) END`,
      )
      .bind(
        owner,
        language,
        published ? name : null,
        published ? 1 : 0,
        published && shareHistory ? crypto.randomUUID() : null,
        published && shareHistory && shareResults ? 1 : 0,
      ),
  ])
}

// A percentage trigger's dollar target would disclose the reference cost.
function publicRule(order: MarketOrder): PublicRule {
  const { side, symbol, kind, direction, target, reference, bps } = order
  if (kind === 'open') return { side, symbol, kind }
  if (kind === 'price') return { side, symbol, kind, direction: direction!, target: target! }
  return { side, symbol, kind, direction: direction!, reference: reference!, bps: bps! }
}

export async function rankings(db: D1Database, fetchBatch = marketBatch): Promise<Ranking[]> {
  const symbols = (
    await db
      .prepare(
        `SELECT DISTINCT p.symbol FROM profile_settings s
    JOIN holdings p ON p.owner=s.owner AND p.feed='market'
    WHERE s.shareValue=1 AND s.publicName IS NOT NULL ORDER BY p.symbol`,
      )
      .all<{ symbol: string }>()
  ).results.map((r) => r.symbol)
  const prices = new Map<string, number>()
  // Bound upstream calls per invocation. A missing quote leaves that account unranked.
  const batches = []
  for (let i = 0; i < symbols.length && batches.length < 40; i += batchSize)
    batches.push(fetchBatch(symbols.slice(i, i + batchSize)))
  for (const batch of await Promise.allSettled(batches)) {
    if (batch.status === 'fulfilled') for (const row of batch.value) prices.set(row.symbol, row.price)
  }

  // Read consent again after upstream I/O. All three queries see a single D1 snapshot.
  const [accounts, holdings, orders] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT s.owner,s.publicName,s.historyKey, w.cash FROM profile_settings s
      LEFT JOIN balances w ON w.owner=s.owner AND w.feed='market' WHERE s.shareValue=1 AND s.publicName IS NOT NULL`),
    db.prepare(`SELECT p.owner,p.symbol,p.shares FROM holdings p JOIN profile_settings s ON p.owner=s.owner
      WHERE s.shareValue=1 AND s.publicName IS NOT NULL AND p.feed='market' ORDER BY p.symbol,p.shares DESC`),
    db.prepare(`SELECT o.owner,o.symbol,o.side,o.kind,o.direction,o.target,o.bps,o.reference
      FROM market_orders o JOIN profile_settings s ON o.owner=s.owner
      WHERE s.shareValue=1 AND s.publicName IS NOT NULL AND o.status='pending' ORDER BY o.symbol,o.side`),
  ])
  const entries = new Map<string, { value: number | null; profile: Ranking }>()
  for (const row of accounts.results) {
    entries.set(String(row.owner), {
      value: Number(row.cash ?? initialCash),
      profile: {
        ...(row.historyKey ? { historyKey: String(row.historyKey) } : {}),
        rank: null,
        netWorth: null,
        name: String(row.publicName),
        symbols: [],
        rules: [],
      },
    })
  }
  for (const p of holdings.results) {
    const entry = entries.get(String(p.owner))!
    const symbol = String(p.symbol),
      price = prices.get(symbol)
    if (entry.profile.symbols.at(-1) === symbol) (entry.profile.hedged ??= []).push(symbol)
    else entry.profile.symbols.push(symbol)
    if (Number(p.shares) < 0) (entry.profile.shorts ??= []).push(symbol)
    entry.value = entry.value === null || !price ? null : entry.value + Number(p.shares) * price
  }
  for (const order of orders.results)
    entries.get(String(order.owner))!.profile.rules.push(publicRule(order as unknown as MarketOrder))
  // Every Market wallet starts at the same value, so net equity orders total return.
  let rank = 0
  let previous: number | null = null
  return [...entries.values()]
    .sort(
      (a, b) =>
        (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.profile.name.localeCompare(b.profile.name),
    )
    .map(({ value, profile }, i) => {
      if (value !== null) {
        if (value !== previous) rank = i + 1
        previous = value
        profile.rank = rank
        profile.netWorth = value
      }
      return profile
    })
}

// Recheck both permissions for every page, even if an old link is reused.
export async function publicHistory(db: D1Database, key: string, page: number) {
  const size = 20

  // Both queries see the same consent and trade snapshot. Never send quantities or internal IDs.
  const [visible, ledger] = await db.batch<PublicTrade & { id: number; shares: number }>([
    db
      .prepare(
        `SELECT t.id,t.symbol,t.side,t.short,t.price,t.created FROM trades t
 WHERE t.owner=(SELECT owner FROM profile_settings WHERE historyKey=? AND shareValue=1 AND publicName IS NOT NULL)
 AND t.feed='market' ORDER BY t.id DESC LIMIT ? OFFSET ?`,
      )
      .bind(key, size + 1, page * size),
    db
      .prepare(
        `SELECT id,symbol,side,short,price,shares FROM trades
 WHERE owner=(SELECT owner FROM profile_settings WHERE historyKey=? AND shareValue=1 AND publicName IS NOT NULL AND shareResults=1)
 AND feed='market' ORDER BY id`,
      )
      .bind(key),
  ])
  const trades = new Map<number, PublicTrade>()
  for (const { id, symbol, side, price, created, short } of visible.results.slice(0, size))
    trades.set(id, { symbol, side, price, created, ...(short ? { short: true } : {}) })
  // Mirror the settle trigger's average-cost allocation, including its per-sale cent rounding.
  const positions = new Map<string, { shares: number; basis: number }>()
  for (const f of ledger.results) {
    const key = (f.short ? 'short:' : 'long:') + f.symbol
    const pos = positions.get(key) ?? { shares: 0, basis: 0 }
    if (f.short ? f.side === 'Sell' : f.side === 'Buy') {
      pos.shares += f.shares
      pos.basis += f.shares * f.price
      positions.set(key, pos)
    } else {
      const cost = Math.round((pos.basis * f.shares) / pos.shares)
      const row = trades.get(f.id)
      if (row && cost > 0) {
        row.realized = (f.shares * f.price - cost) * (f.short ? -1 : 1)
        row.realizedReturn = row.realized / cost
      }
      pos.shares -= f.shares
      pos.basis -= cost
      if (!pos.shares) positions.delete(key)
    }
  }
  return { trades: [...trades.values()], more: visible.results.length > size }
}
