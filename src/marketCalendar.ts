// Standard NYSE / Nasdaq equity sessions. Early closes do not move the opening bell.
// https://www.nyse.com/markets/hours-calendars
export const exchangeZone = 'America/New_York'
const hour = new Intl.DateTimeFormat('en-US', { timeZone: exchangeZone, hour: '2-digit', hourCycle: 'h23' })
const day = 86400000

// Gregorian Easter computus, for the Good Friday closure.
function goodFriday(year: number) {
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1) - 2 * day
}
export function usMarketClosed(date: number) {
  const d = new Date(date),
    w = d.getUTCDay(),
    m = d.getUTCMonth() + 1,
    n = d.getUTCDate(),
    y = d.getUTCFullYear()
  if (w === 0 || w === 6) return true
  if (m === 1 && (n === 1 || (w === 1 && n === 2))) return true // Saturday New Year's Day does not close Friday
  if (w === 1) {
    if ((m === 1 || m === 2) && n >= 15 && n <= 21) return true
    if (m === 5 && n >= 25) return true
    if (m === 9 && n <= 7) return true
  }
  if (m === 11 && w === 4 && n >= 22 && n <= 28) return true
  if (date === goodFriday(y) || date === Date.UTC(2025, 0, 9)) return true
  const fixed = m === 6 && y >= 2022 ? 19 : m === 7 ? 4 : m === 12 ? 25 : 0
  return fixed > 0 && (n === fixed || (w === 5 && n === fixed - 1) || (w === 1 && n === fixed + 1))
}
export function nextMarketOpen(now: number) {
  for (let date = Math.floor(now / day) * day; ; date += day) {
    if (usMarketClosed(date)) continue
    // At 14:30 UTC New York is either 09:30 or 10:30. Use the candidate day's offset.
    const probe = date + 870 * 60000
    const open = probe + (9 - Number(hour.format(probe))) * 3600000
    if (open > now) return open
  }
}

export function torontoClosed(date: number) {
  const d = new Date(date),
    w = d.getUTCDay(),
    m = d.getUTCMonth() + 1,
    n = d.getUTCDate()
  if (w === 0 || w === 6 || date === goodFriday(d.getUTCFullYear())) return true
  if (
    w === 1 &&
    ((m === 2 && n >= 15 && n <= 21) ||
      (m === 5 && n >= 18 && n <= 24) ||
      ((m === 8 || m === 9) && n <= 7) ||
      (m === 10 && n >= 8 && n <= 14))
  )
    return true
  if ((m === 1 || m === 7) && (n === 1 || (w === 1 && n <= 3))) return true
  return m === 12 && (n === 25 || n === 26 || ((w === 1 || w === 2) && (n === 27 || n === 28)))
}
export type Account = 'practice' | 'market' | 'cad'
export function marketOpenAt(account: Account, now: number) {
  if (account === 'practice') return true
  const midnight = Math.floor(now / day) * day
  if (account === 'cad' ? torontoClosed(midnight) : usMarketClosed(midnight)) return false
  const d = new Date(now),
    m = d.getUTCMonth() + 1,
    n = d.getUTCDate()
  const early =
    (m === 12 && n === 24) ||
    (account === 'market' &&
      ((m === 7 && n === 3) || (m === 11 && d.getUTCDay() === 5 && n >= 23 && n <= 29)))
  const minutes = Number(hour.format(now)) * 60 + d.getUTCMinutes()
  return minutes >= 570 && minutes < (early ? 780 : 960)
}
// Schedule the first refresh after the next bell without polling overnight.
export function refreshDelay(account: Account, auto: boolean, now = Date.now()): number | false {
  if (!auto) return false
  if (marketOpenAt(account, now)) return 15000
  for (let date = Math.floor(now / day) * day; date < now + 10 * day; date += day) {
    const probe = date + 870 * 60000
    const open = probe + (9 - Number(hour.format(probe))) * 3600000
    if (open > now && marketOpenAt(account, open)) return open - now + 1000
  }
  return false
}
