import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { aligned, delta, terms, type Rates, type Observation } from '../rates'
import { bonds, impact } from '../income'
import { percent } from '../shared'
import { useText } from './i18n'
import { api } from './api'
import { Spark } from './discovery'

export function useRates(enabled = true) {
  return useQuery({ queryKey: ['rates'], queryFn: () => api<Rates>('rates'), staleTime: 3600000, enabled })
}
const pct = (v: number) => v.toFixed(2) + '%'
const bp = (v: number | null) => (v == null ? '—' : (v > 0 ? '+' : '') + v + ' bp')
export function RateBoard({ data, retry, loading }: { data?: Rates; retry: () => void; loading: boolean }) {
  const tr = useText()
  const [selected, choose] = useState<string>('10Y')
  if (!data)
    return (
      <p>
        {loading ? (
          tr('Loading…')
        ) : (
          <>
            {tr('Rates unavailable.')}{' '}
            <button className="link" onClick={retry}>
              {tr('Retry')}
            </button>
          </>
        )}
      </p>
    )
  const entries: [string, Observation[]][] = [
    ['Fed funds', data.fed],
    ...terms.map((t) => [t, data.curve[t]] as [string, Observation[]]),
  ]
  const series = entries.find(([k]) => k === selected)![1]
  const latest = aligned(data.curve).at(-1)
  const spread = latest ? Math.round((latest.values[2] - latest.values[1]) * 100) : 0
  const min = latest ? Math.min(...latest.values) : 0
  const span = latest ? Math.max(0.01, Math.max(...latest.values) - min) : 1
  return (
    <section className="rateboard">
      <h3>{tr('US interest rates')}</h3>
      <small>
        {tr('Daily observations · 1 bp = 0.01 percentage points')} · {data.treasurySource}
        {data.fed.length > 0 && data.fedSource !== data.treasurySource ? ' / ' + data.fedSource : ''}
      </small>
      <div className="ratelist">
        {entries.map(([k, rows]) => {
          const last = rows.at(-1)
          return (
            <button key={k} disabled={!last} aria-pressed={selected === k} onClick={() => choose(k)}>
              {tr(k)} <strong>{last ? pct(last.value) : '—'}</strong>
              {last && (
                <>
                  <span>{bp(delta(rows))}</span>
                  <small>{last.date}</small>
                </>
              )}
            </button>
          )
        })}
      </div>
      <div className="rateplots">
        {latest && (
          <div>
            <b>{tr('Treasury yield curve')}</b>
            <small>
              {latest.date} · 10Y − 2Y {bp(spread)} ·{' '}
              {tr(spread < 0 ? 'Inverted' : spread === 0 ? 'Flat' : 'Positive')}
            </small>
            <svg viewBox="0 0 288 108" role="img" aria-label={tr('Treasury yield curve')}>
              <polyline
                fill="none"
                stroke="var(--blue)"
                strokeWidth="2"
                points={latest.values
                  .map((v, i) => [24 + 80 * i, 76 - (50 * (v - min)) / span].join(','))
                  .join(' ')}
              />
              {latest.values.map((v, i) => (
                <g
                  key={i}
                  transform={'translate(' + (24 + 80 * i) + ',0)'}
                  textAnchor="middle"
                  fontSize="12"
                  fill="currentColor"
                >
                  <circle cy={76 - (50 * (v - min)) / span} r="4" fill="var(--blue)" />
                  <text y={65 - (50 * (v - min)) / span}>{pct(v)}</text>
                  <text y="103">{terms[i]}</text>
                </g>
              ))}
            </svg>
          </div>
        )}
        {series.length > 1 && (
          <div>
            <b>
              {tr(selected)} · {tr('Rate history')}
            </b>
            <small>
              {series[0].date} – {series.at(-1)!.date} · {pct(series[0].value)} → {pct(series.at(-1)!.value)}
            </small>
            <Spark points={series.map((p) => p.value)} up={series.at(-1)!.value >= series[0].value} />
          </div>
        )}
      </div>
      <small>
        {tr(
          'Fund price impact uses the latest daily 10Y change as a parallel rate shift. Duration and risk are estimates. Actual prices can differ.',
        )}
      </small>
    </section>
  )
}
export function Simulator() {
  const tr = useText()
  const [open, setOpen] = useState(false)
  const [shift, setShift] = useState(0)
  const q = useRates(open)
  const base = q.data?.curve['10Y'].at(-1)
  return (
    <div className="funds simulator">
      <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {tr('Rate simulator')}
      </button>
      {open && (
        <div className="scenario">
          {base ? (
            <p>
              10Y · {base.date} · {pct(base.value)} → <b>{pct(base.value + shift)}</b>
            </p>
          ) : (
            <p>{tr(q.isLoading ? 'Loading…' : 'Rates unavailable.')}</p>
          )}
          <label>
            {tr('Rate change')}{' '}
            <strong>
              {shift > 0 ? '+' : ''}
              {shift.toFixed(2)} {tr('percentage points')}
            </strong>
            <input
              type="range"
              min="-2"
              max="2"
              step=".25"
              value={shift}
              onChange={(e) => setShift(+e.target.value)}
            />
          </label>
          <small>
            {tr(
              'Estimated price move ≈ −duration × rate change. Longer duration means more sensitivity. Risk and duration are illustrative estimates. Credit spreads and other factors can change results.',
            )}
          </small>
          {Object.keys(bonds).map((id) => (
            <div className="spread" key={id}>
              <b>{id}</b>
              <span>{percent(impact(id, shift) || 0)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
