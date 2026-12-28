import { regularWindow } from './orders'
import type { Quote } from '../shared'

import { z } from 'zod'
import { day, type FundData } from '../income'
import { request, ticker, quote } from './market'

const data = z.object({
  chart: z.object({
    result: z
      .array(
        z.object({
          meta: z.object({
            symbol: ticker,
            currency: z.literal('USD'),
            instrumentType: z.literal('ETF'),
            regularMarketTime: z.number().positive(),
          }),
          timestamp: z.array(z.number().positive()),
          indicators: z.object({
            quote: z.array(z.object({ close: z.array(z.number().nullable()) })).min(1),
          }),
          events: z
            .object({
              dividends: z
                .record(z.string(), z.object({ date: z.number().positive(), amount: z.number().positive() }))
                .optional(),
            })
            .optional(),
        }),
      )
      .min(1),
  }),
})
export const midnight = (time: number) => Math.floor(time / day) * day
export function parseFund(raw: unknown, symbol: string): FundData {
  const result = data.parse(raw).chart.result[0]
  const close = result.indicators.quote[0].close
  if (symbol !== result.meta.symbol || close.length !== result.timestamp.length)
    throw Error('Invalid history')
  const end = midnight(result.meta.regularMarketTime * 1000)
  const unique = new Map<number, number>()
  result.timestamp.forEach((stamp, i) => {
    const time = midnight(stamp * 1000),
      price = close[i]
    if (price && price > 0 && time <= end) unique.set(time, price)
  })
  if (!unique.size) throw Error('No closes')
  const prices = [...unique].sort(([a], [b]) => a - b).map(([time, price]) => ({ time, price }))
  const grouped = new Map<number, number>()
  for (const e of Object.values(result.events?.dividends ?? {})) {
    const time = midnight(e.date * 1000)
    if (time >= prices[0].time && time <= end) {
      if (!unique.has(time)) throw Error('Missing ex-date close')
      grouped.set(time, (grouped.get(time) ?? 0) + e.amount)
    }
  }
  const events = [...grouped].sort(([a], [b]) => a - b).map(([time, amount]) => ({ time, amount }))
  return { prices, events }
}
export async function fundHistory(symbol: string) {
  const raw = await request(
    '/v8/finance/chart/' + ticker.parse(symbol) + '?range=2y&interval=1d&events=div',
    3600,
  )
  return parseFund(raw, symbol)
}

// Ex dates are UTC session dates. US regular hours never cross UTC midnight.
export async function settleIncome(
  db: D1Database,
  symbol: string,
  data: FundData,
  q: Quote,
  now: number,
  started: number,
) {
  const fresh =
    q.isETF &&
    q.symbol === symbol &&
    q.eligible &&
    q.marketState === 'open' &&
    regularWindow(now) &&
    q.sessionEnd &&
    q.sessionEnd > now &&
    q.time <= now &&
    now - q.time <= 120000
  const due = data.events.filter((e) => e.time >= started && e.time + 7 * day <= now)
  if (!due.length) return
  const insert = db.prepare(`INSERT INTO income(owner,symbol,exDate,credited,amount,shares,buyPrice,quoteTime)
 SELECT owner,?1,?2,?3,CAST(round(net*?4) AS INTEGER),net,?5,?6 FROM
 (SELECT owner,sum(CASE side WHEN 'Buy' THEN shares ELSE -shares END) net
 FROM trades WHERE feed='market' AND symbol=?1 AND created<?2 GROUP BY owner)
 WHERE net>0 AND round(net*?4)>0 ON CONFLICT(owner,symbol,exDate) DO NOTHING`)
  await db.batch(
    due.map((e) =>
      insert.bind(symbol, e.time, now, e.amount * 100, fresh ? q.price : null, fresh ? q.time : null),
    ),
  )
}
export async function processIncome(db: D1Database) {
  const now = Date.now()
  if (!regularWindow(now) || Math.floor(now / 60000) % 10 !== 0) return
  const started = await db.prepare('SELECT started FROM income_start').first<number>('started')
  if (!started || now < started + 7 * day) return
  const checks = await db
    .prepare('SELECT symbol FROM fund_checks WHERE checked<? ORDER BY checked LIMIT 3')
    .bind(now - day / 4)
    .all<{ symbol: string }>()
  for (const { symbol } of checks.results) {
    await db.prepare('UPDATE fund_checks SET checked=? WHERE symbol=?').bind(now, symbol).run()
    try {
      const q = await quote('market', symbol, '1D', true)
      if (q.isETF) await settleIncome(db, symbol, await fundHistory(symbol), q, Date.now(), started)
    } catch {
      console.warn('ETF income check failed', symbol)
    }
  }
}
