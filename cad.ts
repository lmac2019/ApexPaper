export const cadStart = 10_000_000
export type CadFill = {
  id: number
  requestId: string
  quoteTime: number
  symbol: string
  quantity: number
  price: number
  fee: number
  cash: number
  created: number
}
export type CadBook = {
  cash: number
  version: number
  fees: number
  holdings: { symbol: string; shares: number; basis: number }[]
  history: (CadFill & { settled: number; realized: number | null })[]
  favorites: string[]
}

export type SessionFx = { rate: number; date: string; previous: number }
export const usListing = (symbol: string) => !symbol.includes('.')

const fxTiers = [
  { min: 6_000_000, points: 145 },
  { min: 2_500_000, points: 160 },
  { min: 1, points: 230 },
]

// The lower spread at each threshold can make a larger order cheaper.
// Search each tier separately and allow one cent for the two rounded components.
export function maxUsdShares(cash: number, price: number, rate: number) {
  if (!price || !rate) return 0
  let upper = 10_000_000_000
  for (const { min, points } of fxTiers) {
    const limit = Math.floor(((cash + 1) * 10000) / ((rate + points) * price))
    let shares = Math.min(1_000_000, Math.floor(upper / price), limit)
    while (shares * price >= min) {
      if (settleUsd(shares * price, rate, false).total <= cash) return shares
      shares--
    }
    upper = min - 1
  }
  return 0
}

// Amounts are cents. M33 estimates a CAD spread per USD traded, on each side.
export function settleUsd(usd: number, rate: number, sell: boolean) {
  if (!Number.isSafeInteger(usd) || usd < 1 || usd > 10_000_000_000) throw new RangeError('USD amount')
  if (!Number.isSafeInteger(rate) || rate < 5000 || rate > 30000) throw new RangeError('FX rate')
  const { points } = fxTiers.find((tier) => usd >= tier.min)!
  const fee = Math.round((usd * points) / 10000)
  const principal = Math.round((usd * rate) / 10000)
  return { fee, points, principal, total: principal + (sell ? -fee : fee) }
}

export const canadianBonds = [
  'ZAG.TO',
  'VAB.TO',
  'XBB.TO',
  'XSB.TO',
  'VSB.TO',
  'XLB.TO',
  'ZFL.TO',
  'XCB.TO',
  'ZCS.TO',
  'XRB.TO',
]

// Apply fills oldest first. Differences in cash capture the executed conversion
// and fees even when the historical FX reference rate is no longer available.
export function cadLedger(fills: CadFill[], favorites: string[]): CadBook {
  const holdings = new Map<string, { symbol: string; shares: number; basis: number }>()
  let cash = cadStart,
    fees = 0
  const history = fills
    .map((fill) => {
      const { symbol, quantity } = fill
      const settled = Math.abs(fill.cash - cash)
      cash = fill.cash
      fees += fill.fee
      const position = holdings.get(symbol) ?? { symbol, shares: 0, basis: 0 }
      const removed = quantity < 0 ? Math.round((position.basis * -quantity) / position.shares) : 0
      position.basis += quantity > 0 ? settled : -removed
      position.shares += quantity
      if (position.shares) holdings.set(symbol, position)
      else holdings.delete(symbol)
      return { ...fill, settled, realized: quantity < 0 ? settled - removed : null }
    })
    .reverse()
  return { cash, fees, history, version: history[0]?.id ?? 0, holdings: [...holdings.values()], favorites }
}

// Compare equity with the previous close. Undo session fills before pricing
// opening shares, including positions that were fully sold during the day.
export function cadDayChange(
  book: CadBook,
  marks: Map<string, import('./shared').Quote>,
  total: number | null,
) {
  if (total === null) return null
  const day = 86400000
  const latest = Math.max(0, ...Array.from(marks.values(), (q) => q.time))
  if (!latest) return book.history.length ? null : 0
  const session = Math.floor(latest / day) * day
  const opening = new Map(book.holdings.map((p) => [p.symbol, p.shares]))
  let prior = book.cash
  for (const f of book.history) {
    if (f.created < session) break
    if (f.created >= session + day) return null
    prior += f.quantity > 0 ? f.settled : -f.settled
    opening.set(f.symbol, (opening.get(f.symbol) ?? 0) - f.quantity)
  }
  for (const [symbol, shares] of opening) {
    if (!shares) continue
    const q = marks.get(symbol)
    if (!q || q.marketState === 'unsupported') return null
    if (q.time < session) return null
    const fx = usListing(symbol) ? q.fx?.previous : 10000
    const price = q.previous
    if (!price || !fx) return null
    prior += Math.round((price * shares * fx) / 10000)
  }
  return prior > 0 ? total - prior : null
}
