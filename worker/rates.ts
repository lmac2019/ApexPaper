import { terms, type Rates, type Observation } from '../rates'
const treasury =
  'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/'
const ny = 'https://markets.newyorkfed.org/api/rates/unsecured/effr/last/260.json'
async function read(url: string) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(8500),
    redirect: 'follow',
    headers: { 'User-Agent': 'ApexPaper/1.0 (+https://apexpaper.tradepractice.workers.dev)' },
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '400-599': -1 } },
  })
  if (!r.ok) throw Error('Rates unavailable')
  const data = await r.text()
  return data
}
function valid(date: string, value: unknown) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(date) &&
    date <= new Date().toISOString().slice(0, 10) &&
    new Date(date).getTime() > 0 &&
    typeof value === 'string' &&
    /^-?\d+(\.\d+)?$/.test(value) &&
    Math.abs(Number(value)) < 50
  )
}
function sorted(rows: Observation[]) {
  const unique = new Map(rows.map((p) => [p.date, p]))
  return [...unique.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-260)
}
export function csv(raw: string, column: string) {
  const [head, ...rows] = raw.replaceAll('"', '').trim().split(/\r?\n/)
  const i = head.split(',').indexOf(column)
  return sorted(
    rows.flatMap((row) => {
      const cells = row.split(',')
      const date = cells[0].replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, '$3-$1-$2')
      return valid(date, cells[i]) ? [{ date, value: Number(cells[i]) }] : []
    }),
  )
}
async function fred(id: string) {
  const start = new Date(Date.now() - 385 * 86400000).toISOString().slice(0, 10)
  return csv(await read('https://fred.stlouisfed.org/graph/fredgraph.csv?id=' + id + '&cosd=' + start), id)
}
async function funds() {
  try {
    const rows = JSON.parse(await read(ny)).refRates
    const fed = sorted(
      rows.flatMap((p: { effectiveDate: string; percentRate: number; type: string }) =>
        p.type === 'EFFR' && valid(p.effectiveDate, String(p.percentRate))
          ? [{ date: p.effectiveDate, value: p.percentRate }]
          : [],
      ),
    )
    if (fed.length > 1) return { fed, fedSource: 'New York Fed' }
  } catch (e) {
    console.warn(String(e))
  }
  return {
    fed: await fred('DFF').catch((e) => {
      console.warn(e.message)
      return []
    }),
    fedSource: 'FRED',
  }
}
export async function rates(): Promise<Rates> {
  const fed = funds()
  const year = new Date().getUTCFullYear()
  const raw = await Promise.all(
    [year - 1, year].map((y) =>
      read(
        treasury + y + '/all?type=daily_treasury_yield_curve&field_tdr_date_value=' + y + '&page&_format=csv',
      ).catch((e) => {
        console.warn(e.message)
        return ''
      }),
    ),
  )
  const curve = {} as Rates['curve']
  const current = raw[1].includes('10 Yr')
  await Promise.all(
    terms.map(async (t, i) => {
      const name = ['3 Mo', '2 Yr', '10 Yr', '30 Yr'][i]
      curve[t] = current
        ? sorted(raw.flatMap((s) => csv(s, name)))
        : await fred(['DGS3MO', 'DGS2', 'DGS10', 'DGS30'][i]).catch((e) => {
            console.warn(e.message)
            return []
          })
    }),
  )
  const result = { curve, treasurySource: current ? 'US Treasury' : 'FRED', ...(await fed) }
  if (!result.fed.length && !terms.some((t) => curve[t].length)) throw Error('No rates')
  return result
}
