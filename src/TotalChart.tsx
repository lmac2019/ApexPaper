import { useState } from 'react'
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
  auto,
  toggle,
  refresh,
}: {
  account: Account
  ledger: Ledger
  value: number | null
  daily: number | null
  auto: boolean
  toggle: () => void
  refresh: () => void
}) {
  const tr = useText()
  const [period, setPeriod] = useState<Period>('1M')
  const [selected, setSelected] = useState<string[]>([])
  const toggleComparison = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]))
  const end = Date.now()
  const days = { '1D': 1, '1W': 7, '1M': 31, '3M': 93, '1Y': 366, '5Y': 1827, All: Infinity }
  const earliest = period === '1D' && account !== 'practice' ? 0 : end - days[period] * 86400000
  const ids = [...new Set(ledger.trades.map((t) => t.symbol))].sort()
  const history = useSeries(account, period, ids, 'equity', auto)
  const start =
    earliest || Math.min(end, ...Object.values(history.data).map((points) => points[0]?.time ?? end))
  const delay =
    account === 'practice'
      ? 0
      : period === '1D'
        ? 300000
        : period === '1W'
          ? 900000
          : period === '1M'
            ? 3600000
            : 23400000
  if (!ids.length)
    return (
      <section className="card quote totalChart">
        <h2>{tr('Portfolio value over time')}</h2>
        {tr('Your value history starts with your first trade.')}
      </section>
    )
  function reload() {
    history.refresh()
    refresh()
  }
  if (history.pending) return <section className="card quote empty">{tr('Loading chart…')}</section>
  if (value === null)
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
  const { points, missing } = equityHistory(ledger, history.data, start, end, value, delay)
  const incomplete = missing || ids.some((id) => !history.data[id]?.length)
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
      totalDelay={delay}
      feed={account}
      q={q}
      trades={ledger.trades.map((t) => ({ ...t, quoteTime: t.created }))}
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
      stale={history.error || incomplete}
      saved={false}
      onSave={() => {}}
    />
  )
}
