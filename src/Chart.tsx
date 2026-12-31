import { fillAction } from '../shared'
import { useSeries } from './series'
import { refreshDelay } from './marketCalendar'
import { FundPanel } from './Funds'
import { bonds } from '../income'
import { chartScale } from './chartScale'
import { useText } from './i18n'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useQueries } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, Radio, RefreshCw } from 'lucide-react'
import {
  benchmarks as defaultBenchmarks,
  replayDate,
  percent,
  periods,
  usd,
  type Feed,
  type Fill,
  type MarketOrder,
  type Period,
  type Quote,
  type Point,
} from '../shared'
import { quoteOptions } from './api'
import { Mark, Metric, Save } from './ui'

const timeLabel = (time: number, day: boolean) =>
  new Date(time).toLocaleString(
    'en-US',
    day ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' },
  )
const monthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' })
const calendar = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const weekly = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
type Line = { label: string; color: string; points: Point[] }
export const seriesStyle = (color: string) => ({ '--series': color }) as CSSProperties
export function normalize(points: Point[]) {
  return points.map((p) => ({ ...p, price: p.price / points[0].price - 1 }))
}
// Find the nearest observation for the crosshair, including non-trading gaps.
function nearest(points: Point[], time: number) {
  let left = 0,
    right = points.length - 1
  while (left < right) {
    const mid = Math.floor((left + right) / 2)
    if (points[mid].time < time) left = mid + 1
    else right = mid
  }
  return left > 0 && time - points[left - 1].time < points[left].time - time ? left - 1 : left
}
export function Plot({
  lines,
  trades,
  pending = [],
  base,
  comparisonBase,
  period,
  market = false,
  historical = false,
  ratio = false,
}: {
  lines: Line[]
  trades: Fill[]
  base?: number
  pending?: MarketOrder[]
  comparisonBase?: number
  period: Period
  market?: boolean
  historical?: boolean
  ratio?: boolean
}) {
  const tr = useText()

  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 500, height: 260 })
  const [activeId, setActiveId] = useState<string | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    )
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const compared = ratio || lines.length > 1
  const points = lines[0].points
  if (!points.length) return null
  const start = points[0].time,
    end = points.at(-1)!.time
  const baseline = compared ? 0 : base
  const values = lines.flatMap((s) => s.points.map((p) => p.price))
  if (baseline !== undefined) values.push(baseline)
  const low = Math.min(...values),
    high = Math.max(...values)
  const pad = Math.max((high - low) * 0.11, compared ? 0.0005 : 1)
  const w = size.width,
    h = size.height - 28,
    right = w - (compared ? 65 : 58)
  const sessions = market && (period === '1W' || period === '1M')
  const scale = chartScale(points, sessions ? (period === '1W' ? 15 : 60) * 60000 : Infinity)
  const x = (t: number) => scale.ratio(t) * right
  const days = sessions
    ? points.filter(
        (p, i) => !i || Math.floor(p.time / 86400000) !== Math.floor(points[i - 1].time / 86400000),
      )
    : []
  const y = (v: number) => 7 + ((high + pad - v) / (high - low + 2 * pad)) * (h - 14)
  const path = (line: Line) =>
    line.points.map((p) => x(p.time).toFixed(1) + ',' + y(p.price).toFixed(1)).join(' ')
  const fmt = (n: number) => (compared ? percent(n) : usd(n))
  const week = sessions && period === '1W'
  const count = week
    ? days.length
    : Math.min(
        Math.max(2, Math.floor(right / (sessions ? 65 : 85)) + 1),
        5,
        sessions ? days.length : points.length,
      )
  const ticks = Array.from({ length: count }, (_, i) => {
    if (week) {
      const time = days[i].time
      const next = days[i + 1]?.time ?? end
      return { time, pos: (x(time) + x(next)) / 2 }
    }
    const fraction = i / Math.max(1, count - 1)
    const time = sessions
      ? days[Math.round((days.length - 1) * fraction)].time
      : points[nearest(points, scale.time(fraction))].time
    return { time, pos: sessions ? x(time) : fraction * right }
  }).filter((t, i, arr) => !sessions || !i || t.pos - arr[i - 1].pos >= (week ? 31 : i === 1 ? 63 : 48))
  const color = lines[0].color
  const axisLabel = (time: number) => {
    if (week)
      return new Date(time).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/New_York' })
    if (sessions)
      return new Date(time).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'America/New_York',
      })
    const months = end - start > 180 * 86400000
    if (end - start > 3 * 365 * 86400000) return String(new Date(time).getUTCFullYear())
    if (historical)
      return new Date(time).toLocaleDateString('en-US', {
        timeZone: 'UTC',
        month: 'short',
        ...(months ? { year: 'numeric' } : { day: 'numeric' }),
      })
    return months ? monthYear.format(time) : timeLabel(time, period === '1D')
  }
  const index = hover === null ? null : nearest(points, scale.time(hover))
  const cursor = index === null ? null : points[index]
  // Group nearby fills by side and show one summary at a time.
  const markers = trades.filter((t) => t.quoteTime >= start && t.quoteTime <= end)
  const groups = new Map<string, Fill[]>()
  for (const fill of markers) {
    const bucket =
      period === '1D' ? Math.floor(fill.quoteTime / 60000) : new Date(fill.quoteTime).toDateString()
    const key = fill.symbol + ':' + fillAction(fill) + bucket
    const group = groups.get(key) ?? []
    group.push(fill)
    groups.set(key, group)
  }
  const sorted = [...groups.values()].sort((a, b) => a[0].quoteTime - b[0].quoteTime)
  const flags = sorted.map((group) => {
    const t = group[0],
      buy = t.side === 'Buy',
      actual = x(t.quoteTime)
    // Separate all four actions at a shared quote, even Buy/Cover and Sell/Short.
    const nearby = new Set(
      sorted.filter((g) => Math.abs(x(g[0].quoteTime) - actual) < 4).map((g) => fillAction(g[0])),
    )
    const lanes = (['Buy', 'Cover', 'Sell', 'Short'] as const).filter((action) => nearby.has(action))
    const span = (lanes.length - 1) * 12
    const px = Math.max(0, Math.min(right - span, actual - span / 2)) + lanes.indexOf(fillAction(t)) * 12
    const shares = group.reduce((sum, f) => sum + f.shares, 0)
    const price = group.reduce((sum, f) => sum + f.shares * f.price, 0) / shares
    const date = historical ? replayDate(t.quoteTime) : new Date(t.quoteTime).toLocaleString()
    const label =
      tr(fillAction(t)) +
      (lines[0].label === 'Total' ? ' ' + t.symbol : '') +
      (group.length > 1 ? ' (' + group.length + ')' : '')
    const detail = shares + ' × ' + usd(price) + (group.length > 1 ? ' ' + tr('avg.') : '')
    return {
      id: t.requestId,
      short: t.short,
      px,
      buy,
      label,
      detail,
      date,
      priceY: y(points[nearest(points, t.quoteTime)].price),
    }
  })
  const active = flags.find((f) => f.id === activeId)
  const tipOffset = active ? Math.max(0, Math.min(w - 176, active.px - 88)) : 0
  function clearInspection() {
    setActiveId(null)
    setHover(null)
  }
  function inspect(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const pos = e.clientX - box.left
    const touch = e.pointerType === 'touch'
    const hits = flags
      .filter((f) => Math.abs(f.px - pos) <= (touch ? 16 : 7))
      .sort((a, b) => Math.abs(a.px - pos) - Math.abs(b.px - pos))
    if (hits.length && e.clientY - box.top <= h) {
      // Repeated taps can reach both sides at almost identical timestamps.
      const current = hits.findIndex((f) => f.id === activeId)
      const hit =
        touch &&
        e.type === 'pointerdown' &&
        current >= 0 &&
        Math.abs(hits[current].px - pos) <= Math.abs(hits[0].px - pos) + 2
          ? hits[current + 1]
          : hits[0]
      setActiveId(hit?.id ?? null)
      setHover(null)
    } else {
      setActiveId(null)
      setHover(Math.min(1, Math.max(0, pos / right)))
    }
  }
  // Creation time can fall outside this range, especially after the last close.
  // Pin those flags to the relevant edge. Keep the two sides distinguishable.
  const placed = pending.map((o) => Math.max(0, Math.min(right, x(o.created))))
  return (
    <div
      className="chart"
      ref={ref}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') e.currentTarget.setPointerCapture(e.pointerId)
        inspect(e)
      }}
      onPointerCancel={clearInspection}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') clearInspection()
      }}
      tabIndex={0}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) clearInspection()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') return clearInspection()
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
        e.preventDefault()
        setActiveId(null)
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? points.length - 1
              : (index ?? points.length - 1) + (e.key === 'ArrowLeft' ? -1 : 1)
        setHover(scale.ratio(points[Math.max(0, Math.min(points.length - 1, next))].time))
      }}
      onPointerMove={inspect}
    >
      <svg
        viewBox={'0 0 ' + w + ' ' + size.height}
        fontSize="11"
        fill="var(--muted)"
        role="group"
        aria-label={
          lines.map((s) => s.label + ' ' + fmt(s.points.at(-1)!.price)).join(', ') +
          '. ' +
          markers.length +
          ' trades. ' +
          pending.length +
          ' pending orders.'
        }
      >
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={color} stopOpacity=".25" />
            <stop offset="1" stopColor={color} stopOpacity=".015" />
          </linearGradient>
        </defs>
        {Array.from({ length: 5 }, (_, i) => {
          const value = high + pad - ((high - low + pad * 2) * i) / 4
          return (
            <g key={i}>
              <line x1="0" y1={y(value)} x2={right} y2={y(value)} stroke="var(--grid)" strokeOpacity=".75" />
              <text x={w} y={y(value) + 4} textAnchor="end">
                {compared ? (value * 100).toFixed(2) + '%' : (value / 100).toFixed(2)}
              </text>
            </g>
          )
        })}
        {baseline !== undefined && (
          <line
            x1={0}
            x2={right}
            y1={y(baseline)}
            y2={y(baseline)}
            stroke="var(--muted)"
            strokeDasharray="5 4"
            opacity=".7"
          />
        )}
        {sessions &&
          period === '1W' &&
          days
            .slice(1)
            .map((p) => (
              <line
                key={p.time}
                x1={x(p.time)}
                x2={x(p.time)}
                y1={0}
                y2={h}
                stroke="var(--grid)"
                strokeDasharray="3 4"
              />
            ))}
        {!compared && !points.some((p) => p.gap) && (
          <polygon points={'0,' + h + ' ' + path(lines[0]) + ' ' + right + ',' + h} fill="url(#area)" />
        )}
        {lines
          .slice()
          .reverse()
          .flatMap((line) => {
            const groups: Point[][] = [[]]
            for (const point of line.points) {
              if (point.gap) groups.push([])
              groups.at(-1)!.push(point)
            }
            return groups.map((segment, i) => (
              <polyline
                key={tr(line.label) + i}
                points={path({ ...line, points: segment })}
                stroke={line.color}
                fill="none"
                strokeWidth={line === lines[0] ? 2.2 : 1.7}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))
          })}
        <circle cx={right} cy={y(points.at(-1)!.price)} r="8" fill={color} opacity=".16" />
        <circle cx={right} cy={y(points.at(-1)!.price)} r="4" fill={color} />
        {pending.map((o, i) => {
          const buy = o.side === 'Buy'
          const pair = pending.some(
            (other, j) => other.side !== o.side && Math.abs(placed[j] - placed[i]) < 10,
          )
          const px = Math.max(4, Math.min(right - 4, placed[i])) + (pair ? (buy ? -4 : 4) : 0)
          const target = o.target === null ? null : comparisonBase ? o.target / comparisonBase - 1 : o.target
          return (
            <g className={'pending-marker ' + (buy ? 'up' : 'down')} key={o.id}>
              <title>
                {tr(o.side)} · {o.shares} · {o.target ? usd(o.target) : tr('Next market open')} ·{' '}
                {new Date(o.created).toLocaleString()}
              </title>
              <line
                x1={px}
                x2={px}
                y1="0"
                y2={h}
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray="1 5"
                strokeLinecap="round"
              />
              <circle cx={px} cy={buy ? h - 4 : 4} r="3" fill="currentColor" />
              {target !== null && y(target) >= 0 && y(target) <= h && (
                <line
                  x1={0}
                  x2={right}
                  y1={y(target)}
                  y2={y(target)}
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeDasharray="1 5"
                  strokeLinecap="round"
                />
              )}
            </g>
          )
        })}
        {flags.map((f) => (
          <g
            key={f.id}
            className={f.buy ? 'buy-marker' : 'sell-marker'}
            tabIndex={0}
            role="img"
            aria-label={[f.label, f.date, f.detail].join(' · ')}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) {
                setActiveId(f.id)
                setHover(null)
              }
            }}
          >
            <line
              x1={f.px}
              x2={f.px}
              y1={0}
              y2={h}
              stroke="var(--entry)"
              strokeWidth={active === f ? 3 : 1.5}
            />
            <circle
              cx={f.px}
              cy={f.priceY}
              r={active === f ? 5 : 4}
              stroke={f.short ? 'var(--entry)' : 'var(--entry-bg)'}
              strokeWidth={f.short ? 2 : 1}
              fill={f.short ? 'var(--entry-bg)' : 'var(--entry)'}
            />
          </g>
        ))}
        {ticks.map(({ time, pos }, i) => {
          return (
            <text key={i} x={pos} y={h + 20} textAnchor={i || week ? 'middle' : 'start'}>
              {axisLabel(time)}
            </text>
          )
        })}
        {cursor && (
          <circle
            cx={x(cursor.time)}
            cy={y(cursor.price)}
            r="5"
            fill={color}
            stroke="white"
            strokeWidth={2}
          />
        )}
        {cursor && (
          <line
            x1={x(cursor.time)}
            x2={x(cursor.time)}
            y1="0"
            y2={h}
            stroke="var(--muted)"
            strokeDasharray="4 3"
          />
        )}
      </svg>
      {active && (
        <div
          role="tooltip"
          className={'trade-tip ' + (active.buy ? 'trade-buy' : 'trade-sell')}
          data-placement={active.priceY < 90 ? 'below' : 'above'}
          style={
            {
              left: tipOffset,
              top: active.priceY,
              '--pointer-x': active.px - tipOffset + 'px',
            } as CSSProperties
          }
        >
          <b>{active.label}</b> · {active.detail}
          <br />
          {active.date}
        </div>
      )}
      {cursor && (
        <div
          className="tip"
          style={{
            left: Math.min(w - 162, Math.max(0, x(cursor.time) + (x(cursor.time) > w / 2 ? -172 : 12))),
          }}
        >
          {historical
            ? replayDate(cursor.time)
            : sessions
              ? new Date(cursor.time).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                  timeZone: 'America/New_York',
                }) + ' ET'
              : ['1Y', '5Y', 'All', '3M'].includes(period)
                ? calendar.format(cursor.time)
                : weekly.format(cursor.time)}
          {!compared && base && (
            <div>
              {tr('Change')}
              <b>{percent(cursor.price / base - 1)}</b>
            </div>
          )}
          {lines.map((line) => (
            <div key={tr(line.label)}>
              {tr(line.label)}
              <b>{fmt(line.points[nearest(line.points, cursor.time)].price)}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

type ChartProps = {
  totalDelay?: number
  total?: boolean
  feed: Feed | 'cad'
  q: Quote
  trades: Fill[]
  pending: MarketOrder[]
  period: Period
  selected: string[]
  toggleComparison: (symbol: string) => void
  setPeriod: (period: Period) => void
  checkedAt: number
  checking: boolean
  polling: boolean
  toggle: () => void
  refresh: () => void
  stale: boolean
  saved: boolean
  onSave: (symbol: string) => void
}
export function Chart({
  totalDelay = 0,
  total = false,
  feed,
  q,
  trades,
  pending,
  period,
  selected,
  toggleComparison,
  setPeriod,
  checkedAt,
  checking,
  polling,
  toggle,
  refresh,
  stale,
  saved,
  onSave,
}: ChartProps) {
  const tr = useText()

  const benchmarks =
    feed === 'cad'
      ? [
          { ...defaultBenchmarks[0], symbol: 'XEQT.TO', label: 'XEQT' },
          { ...defaultBenchmarks[1], symbol: 'VFV.TO', label: 'VFV · S&P 500' },
          { ...defaultBenchmarks[2], symbol: 'ZNQ.TO', label: 'ZNQ · Nasdaq-100' },
        ]
      : defaultBenchmarks
  const fund = feed === 'market' && q.isETF && q.currency === 'USD'
  const [mode, setMode] = useState(fund && bonds[q.symbol] ? 'Total return' : 'Price')
  const priceView = !fund || mode === 'Price'
  const others = !priceView ? [] : benchmarks.filter((b) => selected.includes(b.symbol))
  const history = useSeries(feed, period, total ? others.map((b) => b.symbol) : [], 'equity', polling)
  const comparisons = useQueries({
    queries: (total ? [] : others).map((b) => ({
      ...quoteOptions(feed, b.symbol, period),
      refetchInterval: () => refreshDelay(feed, polling),
    })),
  })
  const lines: Line[] = [{ label: q.symbol, color: 'var(--blue)', points: q.points }]
  // Use the common time window. Never substitute a synthetic benchmark.
  const ready = total
    ? others.flatMap((b) =>
        history.data[b.symbol]?.length ? [{ ...b, points: history.data[b.symbol] }] : [],
      )
    : comparisons.flatMap((r, i) => (r.data && !r.isError ? [{ ...others[i], points: r.data.points }] : []))
  const start = Math.max(q.points[0].time, ...ready.map((r) => r.points[0].time))
  // Keep the latest trade visible when the benchmark refresh trails the stock.
  const end = q.time
  const common = total
    ? sharedBars(lines[0], ready, totalDelay)
    : [lines[0], ...ready].map((line) => ({
        ...line,
        points: line.points.filter((p) => p.time >= start && p.time <= end),
      }))
  const overlap = common.every((l) => l.points.length > 1)
  if (ready.length && overlap) {
    lines.splice(0, 1, ...common.map((l) => ({ ...l, points: normalize(l.points) })))
  }
  const base = !priceView || period === '1D' ? q.previous : q.points[0].price
  const diff = q.price - base
  if (lines.length === 1 && diff !== 0) lines[0].color = diff < 0 ? 'var(--red)' : 'var(--green)'
  const Direction = diff >= 0 ? ArrowUpRight : ArrowDownRight
  return (
    <section className={total ? 'card quote totalChart' : 'card quote'}>
      <div className="spread">
        <div className="row identity">
          {!total && <Mark symbol={q.symbol} />}
          <div>
            <div className="row">
              <b>{total ? tr('Total') : q.symbol}</b>
              {!total && <Save symbol={q.symbol} saved={saved} onSave={onSave} />}
            </div>
            <small>
              {q.name} · {tr(q.exchange)}
            </small>
          </div>
        </div>
        <button className="toggle" aria-pressed={polling} onClick={toggle}>
          <Radio className="i" />
          {tr('Auto · 15s')}
          <span className="track" />
        </button>
      </div>
      <div className="row priceline">
        <span className="price">
          {feed === 'cad' ? (q.currency === 'USD' ? 'US' : 'C') : ''}
          {usd(q.price)}
        </span>
        <span className={'pill ' + (diff < 0 ? 'loss' : 'gain')}>
          <Direction className="i" />
          {diff >= 0 ? '+' : ''}
          {usd(diff)} ({percent(diff / base)})
        </span>
        <span className="dim">{!priceView || period === '1D' ? tr('Day') : tr(period)}</span>
      </div>
      <div className="row status">
        <small className={stale ? 'down' : ''}>
          {stale
            ? tr(total ? 'Incomplete price history' : 'Update failed')
            : feed !== 'practice'
              ? tr('Yahoo Finance · May be delayed')
              : tr('Simulated prices')}{' '}
          ·{' '}
          {new Date(q.time).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: false,
            second: '2-digit',
          })}
        </small>
        <button aria-label={tr('Refresh price')} onClick={refresh}>
          <RefreshCw size={14} />
        </button>
      </div>
      {polling && (
        <small className="poll-state">
          <span />
          {tr('All charts')} ·{' '}
          {checking ? tr('Checking…') : tr('Last checked') + ' ' + new Date(checkedAt).toLocaleTimeString()}
          {feed !== 'practice' && q.marketState === 'closed' ? ' · ' + tr('Market closed') : ''}
        </small>
      )}
      {fund && (
        <div className="fundtabs">
          {['Total return', 'Price', 'Yield history', 'Distributions'].map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {tr(m)}
            </button>
          ))}
        </div>
      )}
      {!priceView ? (
        <FundPanel mode={mode} symbol={q.symbol} Plot={Plot} />
      ) : (
        <>
          <div className="timeframe">
            <div className="range">
              {periods
                .filter((p) => !total || (p !== '3M' && p !== 'All' && (feed !== 'practice' || p !== '5Y')))
                .map((p) => (
                  <button
                    key={tr(p)}
                    aria-pressed={p === period}
                    className={p === period ? 'active' : ''}
                    onClick={() => setPeriod(p)}
                  >
                    {tr(p)}
                  </button>
                ))}
            </div>
            {period !== '1D' && (
              <small className="dates">{calendar.formatRange(lines[0].points[0].time, q.time)}</small>
            )}
          </div>
          <div className="compare">
            <span>{tr('Compare')}</span>
            {benchmarks.map((b) => (
              <button
                key={b.symbol}
                aria-pressed={selected.includes(b.symbol)}
                style={seriesStyle(b.color)}
                onClick={() => toggleComparison(b.symbol)}
              >
                {tr(b.label)}
              </button>
            ))}
          </div>
          {(history.error || comparisons.some((r) => r.isError)) && (
            <small role="alert">{tr('Some benchmarks are unavailable.')}</small>
          )}
          {(history.pending || comparisons.some((r) => r.isPending)) && (
            <small>{tr('Loading comparisons…')}</small>
          )}
          {ready.length > 0 && !overlap && <small>{tr('No overlapping data in this period.')}</small>}
          {lines.length > 1 && (
            <div className="legend">
              {lines.map((l) => (
                <span key={tr(l.label)} style={seriesStyle(l.color)}>
                  {tr(l.label)} {percent(l.points.at(-1)!.price)}
                </span>
              ))}
            </div>
          )}
          {pending.length > 0 && (
            <div className="pending-key">
              {pending.map((o) => (
                <span
                  key={o.id}
                  className={o.side === 'Buy' ? 'up' : 'down'}
                  title={new Date(o.created).toLocaleString()}
                >
                  {tr('Pending ')}
                  {tr(o.side)} · {o.shares} ×{' '}
                  {o.target
                    ? (o.direction === 'above' ? '≥ ' : '≤ ') + usd(o.target)
                    : tr('Next market open')}
                </span>
              ))}
            </div>
          )}
          {q.points.length > 1 ? (
            <Plot
              market={feed !== 'practice'}
              key={period + selected.join()}
              base={base}
              lines={lines}
              trades={trades}
              period={period}
              pending={pending}
              comparisonBase={lines.length > 1 ? common[0].points[0].price : undefined}
            />
          ) : (
            <div className="empty">{tr('Waiting for more price points.')}</div>
          )}
          <div className="stats">
            <Metric label={tr('First')}>{usd(q.open)}</Metric>
            <Metric label={tr('High')}>{usd(q.high)}</Metric>
            <Metric label={tr('Low')}>{usd(q.low)}</Metric>
            {!total && <Metric label={tr('Day volume')}>{q.volume ? compact.format(q.volume) : '—'}</Metric>}
          </div>
        </>
      )}
    </section>
  )
}

// Compare a portfolio and its benchmarks at the same instants. A historical
// close is only observable once its bar ends. The latest quote is available now.
function sharedBars(base: Line, benchmarks: Line[], delay: number): Line[] {
  const result: Line[] = [base, ...benchmarks].map((line) => ({ ...line, points: [] }))
  const cursors = benchmarks.map(() => -1)
  for (const point of base.points) {
    const cutoff = point.time - (point === base.points.at(-1) ? 0 : delay)
    const matches = benchmarks.map(({ points }, i) => {
      while (cursors[i] + 1 < points.length && points[cursors[i] + 1].time <= cutoff) cursors[i]++
      return points[cursors[i]]
    })
    if (matches.some((p) => !p)) continue
    result[0].points.push(point)
    matches.forEach((mark, i) => result[i + 1].points.push({ ...point, price: mark.price }))
  }
  return result
}
