import { initialCash, type Fill, type Point, type Portfolio, type Quote } from '../shared'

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
) {
  const events = [
    ...trades.map((t) => ({
      time: t.quoteTime,
      cash: tradeCash(t),
      symbol: t.symbol,
      shares: (t.side === 'Buy' ? 1 : -1) * t.shares,
    })),
    ...(income ?? []).map((c) => ({ time: c.credited, cash: c.amount, symbol: '', shares: 0 })),
  ].sort((a, b) => a.time - b.time)
  const times = new Set<number>([start])
  for (const points of Object.values(series))
    for (const p of points) if (p.time >= start && p.time < end) times.add(p.time)
  for (const e of events) if (e.time >= start && e.time < end) times.add(e.time)
  let cash = initialCash,
    index = 0
  const positions = new Map<string, number>(),
    cursors = new Map<string, number>()
  const result: Point[] = []
  let missing = false
  for (const time of [...times].sort((a, b) => a - b)) {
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
      const points = series[symbol] ?? []
      let cursor = cursors.get(symbol) ?? -1
      while (cursor + 1 < points.length && points[cursor + 1].time <= time) cursor++
      cursors.set(symbol, cursor)
      if (cursor < 0) {
        price = NaN
        break
      }
      price += Math.round(points[cursor].price * shares)
    }
    if (Number.isFinite(price)) result.push({ time, price })
    else missing = true
  }
  result.push({ time: end, price: current })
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
  const start = practice ? now - day : Math.floor((latest || now) / day) * day
  const shares = new Map(portfolio.positions.map((p) => [p.symbol, p.shares]))
  let cash = portfolio.cash
  for (const trade of portfolio.trades) {
    if (trade.quoteTime < start) continue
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
    if (!q?.previous) return null
    cash += count * (q.time < start && !practice ? q.price : q.previous)
  }
  return current - cash
}
