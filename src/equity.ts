import { initialCash, type Fill, type Period, type Point, type Portfolio, type Quote } from '../shared'

export type EquityFill = Fill & { settled?: number }
export type Ledger = { trades: EquityFill[]; income?: Portfolio['income'] }

function tradeCash(t: EquityFill) {
  return (t.side === 'Buy' ? -1 : 1) * (t.settled ?? t.price * t.shares)
}

// Reconstruct the account from dated cash flows. Never value a holding
// using a price from later in the period or silently treat it as worthless.
export function equityHistory(
  { trades, income }: Ledger,
  series: Record<string, Point[]>,
  start: number,
  end: number,
  current: number,
  delay = 0,
) {
  const events = [
    ...trades.map((t) => ({
      time: t.created,
      cash: tradeCash(t),
      symbol: t.symbol,
      shares: (t.side === 'Buy' ? 1 : -1) * t.shares,
    })),
    ...(income ?? []).map((c) => ({ time: c.credited, cash: c.amount, symbol: '', shares: 0 })),
  ].sort((a, b) => a.time - b.time)
  const first = events[0]?.time
  const bars = new Map<number, Map<string, number>>()
  for (const [symbol, points] of Object.entries(series)) {
    for (const p of points) {
      // Market providers timestamp bars at the start of the interval.
      const time = p.time + delay
      if (time < Math.max(first, start) || time >= end) continue
      if (!bars.has(time)) bars.set(time, new Map())
      bars.get(time)!.set(symbol, p.price)
    }
  }
  let cash = initialCash,
    index = 0
  const positions = new Map<string, number>()
  const result: Point[] = []
  if (first >= start && first < end) result.push({ time: first, price: initialCash })
  let missing = false,
    gap = false
  for (const [time, prices] of [...bars].sort(([a], [b]) => a - b)) {
    while (index < events.length && events[index].time <= time) {
      const event = events[index++]
      cash += event.cash
      if (!event.shares) continue
      const shares = (positions.get(event.symbol) ?? 0) + event.shares
      if (shares) positions.set(event.symbol, shares)
      else positions.delete(event.symbol)
    }
    let price = cash
    for (const [symbol, shares] of positions) {
      const mark = prices.get(symbol)
      if (mark === undefined) {
        price = NaN
        break
      }
      price += Math.round(mark * shares)
    }
    if (!Number.isFinite(price)) {
      gap = true
      missing = true
      continue
    }
    result.push({ time, price, ...(gap ? { gap: true } : {}) })
    gap = false
  }
  result.push({ time: end, price: current, ...(gap ? { gap: true } : {}) })
  return { points: result, missing }
}

export function usdDayChange(
  portfolio: Portfolio,
  marks: Map<string, Quote>,
  current: number,
  practice: boolean,
  now = Date.now(),
) {
  const day = 86400000
  const latest = Math.max(0, ...[...marks.values()].map((q) => q.time))
  if (!practice && !latest && portfolio.trades.length) return null
  const start = practice ? now - day : Math.floor((latest || now) / day) * day
  const shares = new Map(portfolio.positions.map((p) => [p.symbol, p.shares]))
  let cash = portfolio.cash
  for (const trade of portfolio.trades) {
    if (trade.created < start) continue
    cash -= tradeCash(trade)
    shares.set(
      trade.symbol,
      (shares.get(trade.symbol) ?? 0) + (trade.side === 'Buy' ? -trade.shares : trade.shares),
    )
  }
  for (const credit of portfolio.income ?? []) if (credit.credited >= start) cash -= credit.amount
  for (const [symbol, count] of shares) {
    if (!count) continue
    const q = marks.get(symbol)
    if (!q?.previous || (!practice && q.time < start)) return null
    cash += Math.round(count * q.previous)
  }
  return cash > 0 ? current - cash : null
}

export function tradePeriod(time?: number, now = Date.now()): Period {
  if (!time || new Date(time).toDateString() === new Date(now).toDateString()) return '1D'
  const days = (now - time) / 86400000
  return days < 4
    ? '1W'
    : days < 26
      ? '1M'
      : days < 86
        ? '3M'
        : days < 360
          ? '1Y'
          : days < 1820
            ? '5Y'
            : 'All'
}
