export const initialCash = 10_000_000
export const periods = ['1D', '1W', '1M', '3M', '1Y', '5Y', 'All'] as const
export type Period = (typeof periods)[number]
export type Feed = 'practice' | 'market'
export const bondFunds = [
  'BND',
  'AGG',
  'TLT',
  'IEF',
  'SHY',
  'SGOV',
  'TIP',
  'LQD',
  'HYG',
  'MUB',
  'VCIT',
  'BNDX',
]
export type Language = 'en' | 'zh-CN'
export type Side = 'Buy' | 'Sell'
export const benchmarks = [
  { symbol: 'VT', label: 'VT', color: 'var(--xeqt)' },
  { symbol: '^GSPC', label: 'S&P 500', color: 'var(--sp)' },
  { symbol: '^IXIC', label: 'Nasdaq', color: 'var(--ixic)' },
]
// Prices and cash use cents. Times use Unix milliseconds.
export type Instrument = { symbol: string; name: string }
export type Summary = Instrument & { price: number; previous: number; volume: number; trend?: number[] }
export type RankedStock = Summary & { type: 'Stock' | 'ETF'; time: number }
// Reference prices in cents. A short history cannot stand in for a whole week or year.
export type PriceHistory = {
  symbol: string
  week: number | null
  year: number | null
  month: number[]
  annual: number[]
}
export const batchSize = 20
export type Point = { time: number; price: number; gap?: boolean }
export type Quote = Summary & {
  fx?: import('./cad').SessionFx
  isETF?: boolean
  time: number
  currency: string
  exchange: string
  points: Point[]
  marketState?: 'open' | 'closed' | 'unavailable' | 'stale' | 'unsupported'
  sessionEnd?: number
  eligible: boolean
  reason: string
  open: number
  high: number
  low: number
}
export function fillAction(fill: { side: Side; short?: boolean }) {
  return fill.short ? (fill.side === 'Sell' ? 'Short' : 'Cover') : fill.side
}
export type Fill = {
  short?: boolean
  requestId: string
  symbol: string
  side: Side
  shares: number
  price: number
  quoteTime: number
  created: number
}
export type Position = { symbol: string; basis: number; shares: number }
export type Portfolio = {
  income?: import('./income').Credit[]
  reinvest?: boolean
  cash: number
  positions: Position[]
  trades: Fill[]
  favorites: string[]
  orders?: MarketOrder[]
}
export type Profile = {
  hasCad?: boolean
  user: null | { name: string; email: string; id: string }
  language: Language
  published: boolean
  shareHistory?: boolean
  shareResults?: boolean
  admin: boolean
  github: boolean
  defaultFeed: Feed
}
export type Usage = {
  registered: number
  periods: { days: number; browsers: number; loads: number; users: number; trades: number }[]
}
const usdFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const percentFormat = new Intl.NumberFormat('en-US', {
  style: 'percent',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
})
export const usd = (cents: number) => usdFormat.format(cents / 100)
export const percent = (ratio: number) => percentFormat.format(ratio)

// Daily prices in cents, keyed to the UTC calendar date of the US session.
export type ReplayDay = Point & { benchmark: number }
export type ReplaySummary = {
  id: string
  symbol: string
  start: string
  cursor: number
  length: number
}
export type ReplaySession = ReplaySummary & {
  bars: ReplayDay[]
  cash: number
  shares: number
  trades: Fill[]
}
export type ReplayOrder = Pick<Fill, 'requestId' | 'side' | 'shares'>
export const replayDate = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })

export type Direction = 'above' | 'below'
export type Reference = 'last' | 'cost'
export type PublicRule = { symbol: string; side: Side } & (
  | { kind: 'open' }
  | { kind: 'price'; direction: Direction; target: number }
  | { kind: 'percent'; direction: Direction; bps: number; reference: Reference }
)
export type PublicTrade = Pick<Fill, 'short' | 'symbol' | 'side' | 'price' | 'created'> & {
  realized?: number
  realizedReturn?: number
}
export type HistoryPage = { trades: PublicTrade[]; more: boolean }
export type Ranking = {
  historyKey?: string
  netWorth: number | null
  rank: number | null
  name: string
  symbols: string[]
  shorts?: string[]
  hedged?: string[]
  rules: PublicRule[]
}
export type OrderCondition =
  | { kind: 'open' }
  | { kind: 'price'; direction: Direction; target: number }
  | { kind: 'percent'; direction: Direction; reference: Reference; base: number; bps: number }
export function buyingPower(portfolio: Portfolio) {
  const reserved =
    portfolio.orders?.reduce(
      (sum, o) => (o.status === 'pending' && o.side === 'Buy' ? sum + (o.reservedCash ?? 0) : sum),
      0,
    ) ?? 0
  const locked = portfolio.positions.reduce((sum, p) => sum + (p.shares < 0 ? 2 * p.basis : 0), 0)
  return Math.max(0, portfolio.cash - reserved - locked)
}
export type MarketOrder = {
  reservedCash?: number
  id: string
  symbol: string
  side: Side
  shares: number
  kind: OrderCondition['kind']
  direction: Direction | null
  target: number | null
  reference: Reference | null
  base: number | null
  bps: number | null
  status: 'pending' | 'filled' | 'cancelled' | 'rejected'
  created: number
  checked: number
  resolved: number | null
  observedPrice: number | null
  quoteTime: number | null
}

// The first whole cent that actually satisfies the requested percentage.
export function triggerPrice(condition: OrderCondition) {
  if (condition.kind === 'open') return null
  if (condition.kind === 'price') return condition.target
  const { base, bps, direction } = condition
  return direction === 'above'
    ? Math.ceil((base * (10000 + bps)) / 10000)
    : Math.floor((base * (10000 - bps)) / 10000)
}
