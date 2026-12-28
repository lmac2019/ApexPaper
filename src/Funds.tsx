import { RateBoard, useRates } from './Rates'
import { delta } from '../rates'
import { issuer, type Fact } from '../issuers'
import { useState, type ReactNode } from 'react'
import { useQuery, useQueries, useMutation } from '@tanstack/react-query'
import { bonds, impact, performance, type FundData } from '../income'
import { percent, usd, type Portfolio, type RankedStock } from '../shared'
import { useText } from './i18n'
import { api, client } from './api'
import { Spark } from './discovery'
import './funds.css'

function options(id: string) {
  return {
    queryKey: ['fund', id],
    queryFn: () => api<FundData>('fund?symbol=' + id),
    staleTime: 3600000,
    select: performance,
  }
}
const date = (time: number) => new Date(time).toISOString().slice(0, 10)
const rate = (v?: number | null) => (v == null ? '—' : (v * 100).toFixed(2) + '%')
const dollars = (n: number) => usd(n * 100)
const ids = Object.keys(bonds)
const sorts = ['Fund type', 'Trailing yield', '1Y total return', 'Duration', 'Risk']
const risks = ['Lower', 'Moderate', 'Higher']
export function BondBoard({
  stocks,
  filter,
  open,
  actions,
  star,
}: {
  stocks: RankedStock[]
  filter: string
  open: (id: string) => void
  actions: (id: string) => ReactNode
  star: (id: string) => ReactNode
}) {
  const tr = useText()
  const rates = useRates()
  const change = delta(rates.data?.curve['10Y'] ?? [])
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState(sorts[0])
  const results = useQueries({ queries: ids.map(options) })
  const rows = ids
    .map((id, i) => {
      const { category, duration, risk } = bonds[id],
        q = results[i],
        d = q.data
      const score =
        sort === sorts[1]
          ? -(d?.yield ?? -Infinity)
          : sort === sorts[2]
            ? -(d?.total ?? -Infinity)
            : sort === sorts[3]
              ? duration
              : sort === sorts[4]
                ? risks.indexOf(risk)
                : i
      return { id, category, duration, risk, q, d, score, name: stocks.find((s) => s.symbol === id)?.name }
    })
    .filter(
      (r) =>
        (!category || r.category === category) &&
        [r.id, r.name, tr(r.category), r.category]
          .join(' ')
          .toLowerCase()
          .includes(filter.toLowerCase().trim()),
    )
    .sort((a, b) => a.score - b.score)
  return (
    <div className="funds">
      <h2>{tr('Compare bond ETFs')}</h2>
      <p>
        {tr(
          'Trailing yield divides the past year’s payouts by the latest price. Total return includes reinvested payouts. Higher yields can come with greater credit risk.',
        )}
      </p>
      <RateBoard data={rates.data} loading={rates.isLoading} retry={() => rates.refetch()} />
      <div className="fundtools">
        <select aria-label={tr('Fund type')} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{tr('All fund types')}</option>
          {[...new Set(ids.map((id) => bonds[id].category))].map((c) => (
            <option key={c} value={c}>
              {tr(c)}
            </option>
          ))}
        </select>
        <select aria-label={tr('Sort listings')} value={sort} onChange={(e) => setSort(e.target.value)}>
          {sorts.map((s, i) => (
            <option key={s} value={s}>
              {tr(s)}
              {i ? (i < 3 ? ' ↓' : ' ↑') : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="fundgrid">
        {rows.map(({ id, category, duration, risk, d, q, name }) => {
          const move = impact(id, (change ?? 0) / 100)
          return (
            <article key={id}>
              <div className="spread">
                <button
                  className="fundlink"
                  onClick={() => open(id)}
                  aria-label={tr('View ') + id + tr(' chart')}
                  title={name}
                >
                  <b>{id}</b> · {tr(category)}
                </button>
                {star(id)}
              </div>
              <button className="fundtrend" onClick={() => open(id)}>
                <span>
                  {tr('1Y total return')}
                  <strong>{d?.total != null ? percent(d.total) : q.isLoading ? '…' : '—'}</strong>
                </span>
                {d?.full && <Spark points={d.series.map((p) => p.total)} up={d.total! >= 0} />}
                <span>
                  {tr('Trailing yield')}
                  <strong>{rate(d?.yield)}</strong>
                </span>
              </button>
              {q.isError && (
                <button className="link" onClick={() => q.refetch()}>
                  {tr('Retry')}
                </button>
              )}
              <div className="fundmetrics">
                <span>
                  {tr('Duration')}
                  <b>
                    ≈ {duration} {tr('yr')}
                  </b>
                </span>
                <span>
                  {tr('Risk')}
                  <b>{tr(risk)}</b>
                </span>
                <span>
                  {tr('Est. impact')}
                  <b className={move < 0 ? 'loss' : move > 0 ? 'gain' : ''}>
                    {change == null ? '—' : percent(move || 0)}
                  </b>
                </span>
              </div>
              <div className="spread">
                <small>{d ? date(d.series.at(-1)!.time) : '—'}</small>
                {actions(id)}
              </div>
            </article>
          )
        })}
      </div>
      {!rows.length && <p>{tr('No matching listings. Try another name or use the main search.')}</p>}
    </div>
  )
}
function Estimate({ yieldRate }: { yieldRate: number }) {
  const tr = useText(),
    [amount, setAmount] = useState('10000'),
    [compound, setCompound] = useState(false)
  const principal = Math.max(0, Math.min(1e9, Number(amount)))
  const projected = (months: number) =>
    dollars(principal * (compound ? (1 + yieldRate / 12) ** months - 1 : (yieldRate * months) / 12))
  return (
    <div className="scenario">
      <h3>{tr('Estimated income')}</h3>
      <div className="fundtools">
        <label>
          USD{' '}
          <input
            type="number"
            min="0"
            max="1000000000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label>
          <input type="checkbox" checked={compound} onChange={(e) => setCompound(e.target.checked)} />
          {tr('Compound monthly')}
        </label>
      </div>
      <div className="fundmetrics">
        {[1, 12, 60].map((m, i) => (
          <span key={m}>
            {tr(['1 month', '1 year', '5 years'][i])}
            <b>{projected(m)}</b>
          </span>
        ))}
      </div>
      <small>
        {tr(
          'Illustration only. Assumes a constant price and trailing yield spread evenly over 12 months. Actual payouts vary.',
        )}
      </small>
    </div>
  )
}
export function FundPanel({
  symbol,
  mode,
  Plot,
}: {
  symbol: string
  mode: string
  Plot: typeof import('./Chart').Plot
}) {
  const tr = useText()
  const rates = useRates(!!bonds[symbol] && mode === 'Total return')
  const [compare, setCompare] = useState(false)
  const link = issuer(symbol)
  const facts = useQuery({
    queryKey: ['issuer', symbol],
    queryFn: () => api<Fact[]>('issuer?symbol=' + symbol),
    enabled: !!link?.includes('ishares.com'),
    staleTime: 21600000,
  })
  const q = useQuery(options(symbol)),
    d = q.data
  const [pick, setPick] = useState<number>()
  if (!d)
    return (
      <div className="empty">
        {q.isLoading ? (
          tr('Loading…')
        ) : (
          <button onClick={() => q.refetch()}>
            {tr('Some history is unavailable.')} {tr('Retry')}
          </button>
        )}
      </div>
    )
  const last = d.series.at(-1)!,
    start = d.series[0]
  const yieldMode = mode === 'Yield history'
  const points = d.series.flatMap((p) => (p.yield == null ? [] : [{ time: p.time, price: p.yield }]))
  const lines = yieldMode
    ? [{ label: 'Trailing yield', color: 'var(--blue)', points }]
    : [
        {
          label: 'Total return',
          color: 'var(--green)',
          points: d.series.map((p) => ({ time: p.time, price: p.total })),
        },
        {
          label: 'Price',
          color: 'var(--blue)',
          points: d.series.map((p) => ({ time: p.time, price: p.price / start.price - 1 })),
        },
      ]
  const yields = new Map(rates.data?.curve['10Y'].map((p) => [p.date, p.value]))
  const paired = d.series.filter((p) => yields.has(date(p.time)))
  const available = paired.length > 1
  if (!yieldMode && compare && available) {
    const first = paired[0]
    lines.splice(
      0,
      lines.length,
      {
        label: 'Total return',
        color: 'var(--green)',
        points: paired.map((p) => ({ time: p.time, price: (1 + p.total) / (1 + first.total) - 1 })),
      },
      {
        label: '10Y yield',
        color: 'var(--blue)',
        points: paired.map((p) => ({ time: p.time, price: yields.get(date(p.time))! / 100 })),
      },
    )
  }
  const months = Array.from({ length: 13 }, (_, i) => {
    const end = new Date(last.time)
    const stamp = date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 12 + i, 1)).slice(0, 7)
    const events = d.events.filter((e) => date(e.time).startsWith(stamp))
    return { stamp, events, sum: events.reduce((n, e) => n + e.amount, 0) }
  }).filter((m, i) => i > 0 || m.events.length)
  const max = Math.max(...months.map((m) => m.sum), 0.001)
  const chosen = months[pick ?? months.findLastIndex((m) => m.sum > 0)] ?? months.at(-1)!
  return (
    <div className="funds detail">
      <small>
        {d.full ? '1Y' : tr('All available')} · {date(start.time)} – {date(last.time)} · {tr('Daily closes')}
      </small>
      <div className="fundmetrics">
        <span>
          {tr('Total return')}
          <b style={{ color: 'var(--green)' }}>{percent(last.total)}</b>
        </span>
        <span>
          {tr('Price')}
          <b style={{ color: 'var(--blue)' }}>{percent(d.priceChange)}</b>
        </span>
        <span>
          {tr('Trailing yield')}
          <b>{rate(d.yield)}</b>
        </span>
      </div>
      {bonds[symbol] && mode === 'Total return' && available && (
        <label>
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
          {tr('Compare with 10Y Treasury yield')}
        </label>
      )}
      {mode === 'Total return' && compare && available && (
        <small>
          {tr('Green shows cumulative return from the first shared date. Blue shows the 10Y yield level.')}{' '}
          {date(paired[0].time)} – {date(paired.at(-1)!.time)}
        </small>
      )}
      {mode === 'Distributions' ? (
        <>
          <p>{tr('USD per share by ex-dividend month')}</p>
          <div className="payoutbars">
            {months.map((m, i) => (
              <button
                key={m.stamp}
                aria-label={m.stamp + ' $' + m.sum.toFixed(4)}
                aria-pressed={chosen === m}
                onClick={() => setPick(i)}
                onFocus={() => setPick(i)}
                onMouseEnter={() => setPick(i)}
              >
                <i style={{ height: Math.max(1, (m.sum / max) * 90) + '%' }} />
                {m.stamp.slice(-2)}
              </button>
            ))}
          </div>
          <p aria-live="polite">
            {chosen.stamp} · <b>${chosen.sum.toFixed(4)}</b>{' '}
            {chosen.events.map((e) => (
              <small key={e.time}>
                {tr('Ex-date')} {date(e.time)} · ${e.amount.toFixed(4)}
              </small>
            ))}
          </p>
        </>
      ) : lines[0].points.length > 1 ? (
        <Plot key={mode + compare} lines={lines} historical ratio trades={[]} period="1Y" />
      ) : (
        <p>{tr('Some history is unavailable.')}</p>
      )}
      <p>
        {tr(
          yieldMode
            ? 'Trailing yield divides the last 12 months of payouts by each day’s price.'
            : 'Total return assumes fractional reinvestment at each ex-date close. Switch to Price for trade markers and benchmarks.',
        )}
      </p>
      {link && (
        <div className="issuerfacts">
          {facts.data?.map((f) => (
            <small key={f.label}>
              {tr(f.label)} ·{' '}
              <b>
                {f.value.toFixed(2)}
                {f.label === 'Effective duration' ? ' ' + tr('yr') : '%'}
              </b>{' '}
              · {f.date}
            </small>
          ))}
          <a className="link" href={link} target="_blank" rel="noreferrer">
            {tr('Issuer metrics and credit quality')} ↗
          </a>
        </div>
      )}
      {!d.events.length && <small>{tr('No distributions reported for this period.')}</small>}
      {d.yield != null && d.events.length > 0 && <Estimate yieldRate={d.yield} />}
    </div>
  )
}
export function Income({ portfolio, notify }: { portfolio: Portfolio; notify: (s: string) => void }) {
  const tr = useText(),
    credits = portfolio.income ?? []
  const change = useMutation({
    mutationFn: (enabled: boolean) => api('reinvest', { enabled }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['portfolio'] }),
    onError: () => notify(tr('Could not save income settings.')),
  })
  return (
    <div className="funds ledger">
      <h2>
        {tr('ETF income')} · {usd(credits.reduce((sum, c) => sum + c.amount, 0))}
      </h2>
      <p>
        {tr(
          'Market shares held before the ex-date earn virtual cash about 7 days later. This simulated schedule starts at feature launch. Provider delays are possible.',
        )}
      </p>
      <label>
        <input
          type="checkbox"
          checked={change.isPending ? change.variables : !!portfolio.reinvest}
          disabled={change.isPending}
          onChange={(e) => change.mutate(e.target.checked)}
        />
        {tr('Automatically reinvest future ETF income')}
      </label>
      <small>
        {tr(
          'Buy whole shares of the same ETF at payment if still held and a fresh regular-session price is available. Unused cash stays in your account.',
        )}
      </small>
      <details>
        <summary>
          {tr('Payments')} ({credits.length}) · {tr('Reinvested')}{' '}
          {usd(credits.reduce((sum, c) => sum + c.reinvested, 0))}
        </summary>
        {credits.map((c) => (
          <p key={c.symbol + c.exDate}>
            {date(c.credited)} · {c.symbol} · {c.shares} {tr('Shares')} · <b>{usd(c.amount)}</b>
            <small>
              {tr('Ex-date')} {date(c.exDate)} · {tr('Reinvested')} {usd(c.reinvested)}
            </small>
          </p>
        ))}
      </details>
    </div>
  )
}
