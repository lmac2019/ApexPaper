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
  holdings: { symbol: string; shares: number }[]
  history: CadFill[]
  favorites: string[]
}

export type SessionFx = { rate: number; date: string; previous: number }
export const usListing = (symbol: string) => !symbol.includes('.')

// Amounts are cents. M33 estimates a CAD spread per USD traded, on each side.
export function settleUsd(usd: number, rate: number, sell: boolean) {
  if (!Number.isSafeInteger(usd) || usd < 1 || usd > 10_000_000_000) throw new RangeError('USD amount')
  if (!Number.isSafeInteger(rate) || rate < 5000 || rate > 30000) throw new RangeError('FX rate')
  const points = usd < 2_500_000 ? 230 : usd < 6_000_000 ? 160 : 145
  const fee = Math.round((usd * points) / 10000)
  const principal = Math.round((usd * rate) / 10000)
  return { fee, points, principal, total: principal + (sell ? -fee : fee) }
}
