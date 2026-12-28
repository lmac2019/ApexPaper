import { z } from 'zod'
import { batchSize, periods, type Point } from '../shared'
import { hasPracticeSymbol, practice } from './practice'
import { request, canadianSymbol, ticker } from './market'
import { fxTable, priorRate } from './fx'
import { usListing } from '../cad'

const current = z
  .object({
    account: z.enum(['practice', 'cad', 'market']),
    period: z.enum(periods),
    purpose: z.enum(['trend', 'equity']),
    symbols: z
      .string()
      .transform((s) => [...new Set(s.split(','))])
      .pipe(z.array(z.string()).min(1).max(batchSize)),
  })
  .refine(({ account, symbols }) =>
    symbols.every((s) =>
      account === 'practice'
        ? hasPracticeSymbol(s)
        : ticker.safeParse(s).success ||
          (account === 'market' && ['^GSPC', '^IXIC'].includes(s)) ||
          (account === 'cad' && canadianSymbol.safeParse(s).success),
    ),
  )
// Existing M33 clients request span rather than period and purpose.
const spans = { day: '1D', week: '1W', month: '1M', year: '1Y', daily: '5Y' } as const
export const seriesInput = z.preprocess((value) => {
  const legacy = z
    .object({ span: z.enum(['day', 'week', 'month', 'year', 'daily']) })
    .passthrough()
    .safeParse(value)
  if (!legacy.success) return value
  const { span, ...params } = legacy.data
  return {
    ...params,
    period: params.account === 'practice' && span === 'daily' ? '1Y' : spans[span],
    purpose: 'equity',
  }
}, current)
const ranges = {
  '1D': '1d&interval=5m',
  '1W': '5d&interval=15m',
  '1M': '1mo&interval=1h',
  '3M': '3mo&interval=1d',
  '1Y': '1y&interval=1d',
  '5Y': '5y&interval=1d',
  All: 'max&interval=1wk',
}
const spark = z.object({
  symbol: z.string(),
  timestamp: z.array(z.number()),
  close: z.array(z.number().nullable()),
})
export async function series({ account, symbols, period, purpose }: z.infer<typeof seriesInput>) {
  const result: Record<string, Point[]> = {}
  const now = Date.now()
  if (account === 'practice') {
    for (const id of symbols) result[id] = practice(id, period, now).points
    return result
  }
  const convert = account === 'cad' && purpose === 'equity' && symbols.some(usListing)
  const [data, rates] = await Promise.all([
    request(
      '/v8/finance/spark?symbols=' +
        [...symbols].sort().map(encodeURIComponent).join(',') +
        '&range=' +
        ranges[period],
      period === '1D' ? 15 : period === '5Y' ? 900 : 60,
    ),
    convert
      ? fxTable(
          period === 'All' || period === '5Y' ? 1350 : period === '1Y' ? 275 : period === '3M' ? 90 : 40,
        )
      : undefined,
  ])
  const rows = z.record(z.string(), z.unknown()).parse(data)
  for (const id of symbols) {
    const row = spark.safeParse(rows[id])
    if (!row.success || row.data.symbol !== id) continue
    const { timestamp, close } = row.data
    const points: Point[] = []
    for (let i = 0; i < timestamp.length; i++) {
      const time = timestamp[i] * 1000,
        value = close[i]
      if (!value || value <= 0 || time <= 0 || time > now || time <= (points.at(-1)?.time ?? 0)) continue
      const rate = rates && usListing(id) ? priorRate(rates, time)?.rate : 10000
      if (rate) points.push({ time, price: (Math.round(value * 100) * rate) / 10000 })
    }
    if (points.length) result[id] = points
  }
  return result
}
