import { Chart } from './Chart'
import { useText } from './i18n'
import { useSeries } from './series'
import { marketOpenAt, type Account } from './marketCalendar'
import { equityHistory, type Ledger } from './equity'
import { periods, type Period, type Quote } from '../shared'

export function TotalChart({
  account,
  ledger,
  value,
  daily,
  period,
  setPeriod,
  selected,
  toggleComparison,
  auto,
  toggle,
  refresh,
}: {
  account: Account
  ledger: Ledger
  value: number | null
  daily: number | null
  period: Period
  setPeriod: (p: Period) => void
  selected: string[]
  toggleComparison: (s: string) => void
  auto: boolean
  toggle: () => void
  refresh: () => void
}) {
  const tr = useText()
  const anchor = account === 'cad' ? 'XIU.TO' : 'SPY'
  const ids = [anchor, ...ledger.trades.map((t) => t.symbol)]
  const history = useSeries(account, period, ids, 'equity', auto)
  const clock = history.data[anchor] ?? Object.values(history.data).find((points) => points.length)
  function reload() {
    history.refresh()
    refresh()
  }
  if (history.pending) return <section className="card quote empty">{tr('Loading chart…')}</section>
  if (value === null || !clock?.length)
    return (
      <section className="card quote empty">
        {tr('History unavailable')}
        <div className="range">
          {periods.map((p) => (
            <button key={p} aria-pressed={p === period} onClick={() => setPeriod(p)}>
              {tr(p)}
            </button>
          ))}
        </div>{' '}
        <button className="link" onClick={reload}>
          {tr('Retry')}
        </button>
      </section>
    )
  const start = clock[0].time
  const end = Math.max(
    start + 1,
    clock.at(-1)!.time,
    ...ledger.trades.map((t) => t.quoteTime),
    ...(ledger.income ?? []).map((c) => c.credited),
  )
  const { points, missing } = equityHistory(ledger, history.data, start, end, value)
  const prices = points.map((p) => p.price)
  const q: Quote = {
    symbol: 'Total',
    name: tr('Portfolio value'),
    time: end,
    price: value,
    previous: daily === null ? points[0].price : value - daily,
    currency: account === 'cad' ? 'CAD' : 'USD',
    exchange: account === 'cad' ? 'CAD' : 'USD',
    points,
    volume: 0,
    eligible: false,
    reason: '',
    marketState: marketOpenAt(account, Date.now()) ? 'open' : 'closed',
    open: prices[0],
    high: Math.max(...prices),
    low: Math.min(...prices),
  }
  return (
    <Chart
      total
      feed={account}
      q={q}
      trades={ledger.trades}
      pending={[]}
      period={period}
      selected={selected}
      toggleComparison={toggleComparison}
      setPeriod={setPeriod}
      checkedAt={history.checkedAt}
      checking={history.checking}
      polling={auto}
      toggle={() => {
        toggle()
        if (!auto) reload()
      }}
      refresh={reload}
      stale={history.error || missing}
      saved={false}
      onSave={() => {}}
    />
  )
}
