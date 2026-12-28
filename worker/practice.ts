import {
  benchmarks,
  type Instrument,
  type Period,
  type Quote,
  type RankedStock,
  type PriceHistory,
} from '../shared'

import { bondFunds } from '../shared'
// Practice values only. The first two numeric fields are cents and millions of shares.
type Sample = [symbol: string, name: string, base: number, volume: number, aliases?: string]
const samples: Sample[] = [
  ['NVDA', 'NVIDIA', 14126, 229.8],
  ['TSLA', 'Tesla', 27168, 162.4],
  ['PLTR', 'Palantir', 11137, 107.9],
  ['AAPL', 'Apple', 22323, 89.2],
  ['AMD', 'Advanced Micro Devices', 10610, 82.3],
  ['AMZN', 'Amazon', 18036, 68.4],
  ['INTC', 'Intel', 2292, 60.2],
  ['META', 'Meta Platforms', 65837, 41.3, 'Facebook'],
  ['MSFT', 'Microsoft', 45274, 38],
  ['GOOGL', 'Alphabet (Google)', 19635, 31],
  ['GOOG', 'Alphabet Class C', 19887, 17, 'Google'],
  ['SPY', 'SPDR S&P 500 ETF', 54646, 29],
  ['QQQ', 'Invesco QQQ Trust · Nasdaq-100', 46278, 27, 'Nasdaq 100'],
  ['APP', 'AppLovin', 32640, 6.1],
  ['SPCX', 'SpaceX', 15000, 95.1, 'Space Exploration Technologies'],
  ['ANT', 'Anthropic', 14500, 118.9, 'Claude'],
  ['AVGO', 'Broadcom', 33250, 24.7],
  ['MU', 'Micron Technology', 24500, 34.5],
  ['TSM', 'Taiwan Semiconductor', 27230, 13.8, 'TSMC'],
  ['ARM', 'Arm Holdings', 13710, 8.5],
  ['SMCI', 'Super Micro Computer', 3772, 31.1],
  ['SNDK', 'SanDisk', 9510, 58.1],
  ['QCOM', 'Qualcomm', 17800, 11.2],
  ['ORCL', 'Oracle', 17500, 20.3],
  ['CRM', 'Salesforce', 20500, 9.2],
  ['ADBE', 'Adobe', 30570, 5.7],
  ['NFLX', 'Netflix', 9455, 31.7],
  ['SHOP', 'Shopify', 12950, 10.9],
  ['UBER', 'Uber Technologies', 7860, 19.5],
  ['COIN', 'Coinbase', 21800, 12.1],
  ['HOOD', 'Robinhood Markets', 7250, 25.2],
  ['SOFI', 'SoFi Technologies', 1890, 46.2],
  ['RKLB', 'Rocket Lab', 6750, 21.8],
  ['ASTS', 'AST SpaceMobile', 8940, 17.4],
  ['RIVN', 'Rivian Automotive', 1540, 25.9],
  ['F', 'Ford Motor', 1145, 56.8],
  ['BA', 'Boeing', 20180, 7.3],
  ['BRK-B', 'Berkshire Hathaway Class B', 47500, 3.2],
  ['JPM', 'JPMorgan Chase', 28400, 9.1],
  ['BAC', 'Bank of America', 4875, 32.5],
  ['V', 'Visa', 34700, 7.6],
  ['MA', 'Mastercard', 53600, 3.1],
  ['WMT', 'Walmart', 11020, 20.9],
  ['COST', 'Costco Wholesale', 95210, 2.4],
  ['KO', 'Coca-Cola', 7130, 14.5],
  ['DIS', 'Walt Disney', 10880, 9.9],
  ['LLY', 'Eli Lilly', 82700, 3.6],
  ['JNJ', 'Johnson & Johnson', 17200, 8.5],
  ['XOM', 'Exxon Mobil', 11900, 12.3],
  ['VOO', 'Vanguard S&P 500 ETF', 50550, 7.4],
  ['VTI', 'Vanguard Total Stock Market ETF', 28300, 4.9],
  ['IWM', 'iShares Russell 2000 ETF', 22100, 28.6],
  ['GLD', 'SPDR Gold Shares', 32740, 8.3],
  ['BND', 'Vanguard Total Bond Market ETF', 7350, 8.5],
  ['AGG', 'iShares Core US Aggregate Bond ETF', 9900, 8],
  ['TLT', 'iShares 20+ Year Treasury Bond ETF', 8820, 32],
  ['IEF', 'iShares 7–10 Year Treasury Bond ETF', 9560, 7],
  ['SHY', 'iShares 1–3 Year Treasury Bond ETF', 8200, 3.3],
  ['SGOV', 'iShares 0–3 Month Treasury Bond ETF', 10050, 14],
  ['TIP', 'iShares TIPS Bond ETF', 10950, 2.3],
  ['LQD', 'iShares Investment Grade Corporate Bond ETF', 11110, 24],
  ['HYG', 'iShares High Yield Corporate Bond ETF', 7980, 31.5],
  ['MUB', 'iShares National Municipal Bond ETF', 10620, 3.7],
  ['VCIT', 'Vanguard Intermediate-Term Corporate Bond ETF', 8030, 6],
  ['BNDX', 'Vanguard Total International Bond ETF', 4910, 4.2],
  ['VT', 'Vanguard Total World Stock ETF', 12500, 2],
  ['XEQT.TO', 'iShares Core Equity ETF Portfolio', 3431, 1],
  ['^GSPC', 'S&P 500', 620902, 0],
  ['^IXIC', 'Nasdaq Composite', 2128183, 0],
]
const tradable = samples.filter(
  ([symbol]) => symbol !== 'XEQT.TO' && !benchmarks.some((b) => b.symbol === symbol),
)
const active = [...tradable].sort((a, b) => b[3] - a[3])
const etfs = new Set(['SPY', 'QQQ', 'VOO', 'VTI', 'IWM', 'GLD', ...bondFunds])
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
export function findPractice(term: string): Instrument[] {
  const key = clean(term)
  if (!key) return []
  return tradable
    .flatMap(([symbol, name, , , alias = '']) => {
      const fields = [symbol, name, alias].map(clean)
      const rank =
        fields[0] === key
          ? 0
          : fields.includes(key)
            ? 1
            : fields.some((s) => s.startsWith(key))
              ? 2
              : fields.some((s) => s.includes(key))
                ? 3
                : 4
      return rank < 4 ? [{ symbol, name, rank }] : []
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 8)
    .map(({ symbol, name }) => ({ symbol, name }))
}

const minute = 60000
const day = 1440 * minute
const step: Record<Period, number> = {
  '1D': 5 * minute,
  '1W': 30 * minute,
  '1M': 120 * minute,
  '3M': 360 * minute,
  '1Y': day,
  '5Y': 5 * day,
  All: 14 * day,
}
function beginning(time: number, period: Period) {
  if (period === '1D' || period === '1W') return time - (period === '1D' ? 1 : 7) * day
  const d = new Date(time)
  const months =
    period === '1M' ? 1 : period === '3M' ? 3 : period === '5Y' ? 60 : period === 'All' ? 240 : 12
  const date = d.getUTCDate()
  d.setUTCMonth(d.getUTCMonth() - months, 1)
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  return d.setUTCDate(Math.min(date, lastDay))
}

// Stable pseudo-random values at fixed time boundaries. A symbol's path is
// independent of list order, selected chart range, refresh time and account.
function noise(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return (n ^ (n >>> 16)) / 2147483648
}
const tick = 15000
// Original symbols use their old simulated values at this transition point.
const anchor = Date.UTC(2026, 11, 21, 22, 25)
function priceFunction(symbol: string, base: number) {
  const seed = [...symbol].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0), 0)
  // Combine independent increments at different scales, from months down
  // to a single quote tick. Long windows sample the same path as short ones.
  function level(time: number) {
    let total = 0
    for (let span = tick, weight = 0.00032; span <= 365 * day; span *= 4, weight *= 1.85) {
      const t = time / span
      const k = Math.floor(t)
      const id = (seed ^ span) + k
      const a = noise(id)
      total += weight * (a + (noise(id + 1) - a) * (t - k))
    }
    return total
  }
  const origin = level(anchor)
  return (time: number) => Math.round(base * Math.exp(level(time) - origin))
}

function series(sample: Sample, period: Period, now: number, spacing = step[period]) {
  const [symbol, name, base, vol] = sample
  const at = priceFunction(symbol, base)
  const time = Math.floor(now / tick) * tick
  const start = beginning(time, period)
  const points = [{ time: start, price: at(start) }]
  for (let t = (Math.floor(start / spacing) + 1) * spacing; t < time; t += spacing)
    points.push({ time: t, price: at(t) })
  const price = at(time)
  points.push({ time, price })
  return { symbol, name, price, previous: at(time - day), volume: Math.round(vol * 1e6), time, points }
}
export function hasPracticeSymbol(symbol: string) {
  return samples.some(([s]) => s === symbol)
}
export function practice(symbol: string, period: Period, now: number): Quote {
  const sample = samples.find(([s]) => s === symbol)
  if (!sample) throw new Error('Unknown practice symbol')
  const q = series(sample, period, now)
  const prices = q.points.map((p) => p.price)
  const benchmark = symbol === 'XEQT.TO' || benchmarks.some((b) => b.symbol === symbol)
  return {
    ...q,
    currency: symbol === 'XEQT.TO' ? 'CAD' : 'USD',
    exchange: 'Practice',
    eligible: !benchmark,
    reason: benchmark ? 'Comparison only' : '',
    open: prices[0],
    high: Math.max(...prices),
    low: Math.min(...prices),
  }
}
export function practiceActive(now: number): RankedStock[] {
  return active.map((sample) => {
    const { points, ...row } = series(sample, '1D', now, 90 * minute)
    return { ...row, type: etfs.has(row.symbol) ? 'ETF' : 'Stock', trend: points.map((p) => p.price) }
  })
}
export function practiceHistory(symbols: string[], time: number): PriceHistory[] {
  return tradable.flatMap(([symbol, , base]) => {
    if (!symbols.includes(symbol)) return []
    const at = priceFunction(symbol, base)
    return [
      {
        symbol,
        week: at(beginning(time, '1W')),
        year: at(beginning(time, '1Y')),
        annual: Array.from({ length: 365 }, (_, i) => at(time - (365 - i) * day)),
        month: Array.from({ length: 30 }, (_, i) => at(time - (30 - i) * day)),
      },
    ]
  })
}
