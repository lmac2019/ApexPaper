export const day = 86400000
// Approximate modified durations in years for scenario analysis, not live metrics.
export const bonds: Record<
  string,
  { category: string; duration: number; risk: 'Lower' | 'Moderate' | 'Higher' }
> = {
  SGOV: { category: 'Cash parking', duration: 0.1, risk: 'Lower' },
  SHY: { category: 'Short Treasuries', duration: 1.8, risk: 'Lower' },
  IEF: { category: 'Intermediate Treasuries', duration: 7.3, risk: 'Moderate' },
  TLT: { category: 'Long Treasuries', duration: 15.5, risk: 'Higher' },
  BND: { category: 'Broad US', duration: 6, risk: 'Moderate' },
  AGG: { category: 'Broad US', duration: 6, risk: 'Moderate' },
  TIP: { category: 'Inflation protection', duration: 6.5, risk: 'Moderate' },
  LQD: { category: 'Corporate', duration: 8, risk: 'Moderate' },
  VCIT: { category: 'Corporate', duration: 6, risk: 'Moderate' },
  HYG: { category: 'High yield', duration: 3, risk: 'Higher' },
  MUB: { category: 'Municipal', duration: 6, risk: 'Moderate' },
  BNDX: { category: 'International', duration: 7, risk: 'Moderate' },
}
export function impact(symbol: string, change: number) {
  return (-bonds[symbol].duration * change) / 100
}
export type Distribution = { time: number; amount: number }
export type Daily = { time: number; price: number }
export type FundData = { prices: Daily[]; events: Distribution[] }
export type Credit = {
  symbol: string
  exDate: number
  credited: number
  amount: number
  shares: number
  reinvested: number
}
export function yearBefore(time: number) {
  const d = new Date(time)
  const month = d.getUTCMonth()
  d.setUTCFullYear(d.getUTCFullYear() - 1)
  if (d.getUTCMonth() !== month) d.setUTCDate(0)
  return +d
}
// Daily prices and per-share distributions are in dollars. Preserve sub-cent payouts.
export function performance({ prices, events }: FundData) {
  if (!prices.length) return null
  const end = prices.at(-1)!
  const start = yearBefore(end.time)
  const prior = prices.findLast((p) => p.time <= start)
  const first = prior ?? prices[0]
  const full = !!prior && start - prior.time <= 7 * day
  let units = 1
  const series = prices
    .filter((p) => p.time >= first.time)
    .map((p, i) => {
      const trailing = events
        .filter((e) => e.time <= p.time && e.time > yearBefore(p.time))
        .reduce((sum, e) => sum + e.amount, 0)
      const cash = events.find((e) => e.time === p.time)?.amount ?? 0
      if (i) units *= 1 + cash / p.price
      return {
        time: p.time,
        price: p.price,
        total: (units * p.price) / first.price - 1,
        yield: prices[0].time <= yearBefore(p.time) + 5 * day ? trailing / p.price : null,
      }
    })
  const last = series.at(-1)!
  return {
    series,
    full,
    total: full ? last.total : null,
    yield: full ? last.yield : null,
    priceChange: end.price / first.price - 1,
    events: events.filter((e) => e.time > start && e.time <= end.time),
  }
}
