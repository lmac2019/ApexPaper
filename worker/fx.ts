import { usMarketClosed } from '../src/marketCalendar'
const day = 86400000
export async function fxTable(recent = 14) {
  const response = await fetch(
    'https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=' + recent,
    {
      signal: AbortSignal.timeout(6000),
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '400-599': -1 } },
    },
  )
  if (!response.ok) throw new Error('FX unavailable')
  const { observations } = await response.json<{ observations: { d: string; FXUSDCAD?: { v: string } }[] }>()
  const rates = new Map<number, number>()
  for (const row of observations) {
    const rate = Math.round(Number(row.FXUSDCAD?.v) * 10000)
    if (rate >= 5000 && rate <= 30000) rates.set(Date.parse(row.d), rate)
  }
  return rates
}

// Use only completed days so intraday fills never use a later publication.
export function priorRate(rates: Map<number, number>, time: number) {
  const date = Math.floor(time / day) * day
  for (let i = 1; i <= 7; i++) {
    const stamp = date - i * day
    const rate = rates.get(stamp)
    if (rate) return { rate, date: new Date(stamp).toISOString().slice(0, 10) }
  }
  return null
}
export function sessionRates(rates: Map<number, number>, time: number) {
  const current = priorRate(rates, time)
  let lastSession = Math.floor(time / day) * day - day
  for (let i = 0; i < 7 && usMarketClosed(lastSession); i++) lastSession -= day
  const previous = priorRate(rates, lastSession)
  if (!current || !previous) throw new Error('FX unavailable')
  return { ...current, previous: previous.rate }
}
