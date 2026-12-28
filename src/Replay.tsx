import { useText } from './i18n'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, CalendarDays, Pause, Play, StepForward } from 'lucide-react'
import { api, client } from './api'
import { Plot, normalize, seriesStyle } from './Chart'
import { Mark, Metric, Change } from './ui'
import { Trade } from './Trade'
import {
  initialCash,
  percent,
  replayDate,
  usd,
  type ReplayOrder,
  type ReplaySession,
  type ReplaySummary,
} from '../shared'
import './replay.css'

const dateAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
type ReplayProps = {
  symbol: string
  owner?: string
  login: () => void
  notify: (message: string) => void
}

export function Replay({ symbol, owner, login, notify }: ReplayProps) {
  const tr = useText()

  const [ticker, setTicker] = useState(symbol)
  const [start, setStart] = useState(() => dateAgo(180))
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [current, open] = useState<ReplaySession | null>(null)
  const saved = useQuery({
    queryKey: ['replays', owner],
    queryFn: () => api<ReplaySummary[]>('replays'),
    enabled: !!owner && !current,
    staleTime: 0,
  })
  async function load(id?: string) {
    if (!owner) return login()
    setBusy(true)
    fail('')
    try {
      const entry = id
        ? await api<ReplaySession>('replays/' + id)
        : await api<ReplaySession>('replays', { symbol: ticker.trim().toUpperCase(), start })
      open(entry)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function create(e: FormEvent) {
    e.preventDefault()
    void load()
  }
  if (current) return <Player key={current.id} initial={current} notify={notify} close={() => open(null)} />
  return (
    <div className="replay">
      <div className="intro spread">
        <h1>{tr('Historical replay')}</h1>
        <span className="badge">{tr('Daily closes')}</span>
      </div>
      <div className="replay-setup">
        <form className="card replay-form" onSubmit={create}>
          <div className="row">
            <CalendarDays size={20} />
            <h2>{tr('New replay')}</h2>
          </div>
          <p className="dim">
            {tr(
              'Start with $100,000 in virtual cash. Trade one US stock or ETF and compare your return with the S&P 500.',
            )}
          </p>
          <div className="replay-fields">
            <label>
              {tr('Symbol')}
              <input
                required
                aria-label={tr('Replay symbol')}
                pattern="[A-Za-z][A-Za-z0-9\-]{0,11}"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                maxLength={12}
              />
            </label>
            <label>
              {tr('Start date')}
              <input
                required
                type="date"
                max={dateAgo(1)}
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
          </div>
          <small>
            {tr(
              'Use the search bar to find a company. Playback starts at the first available close on or after your date and covers up to one year.',
            )}
          </small>
          <button className="primary" disabled={busy}>
            {busy ? tr('Loading…') : owner ? tr('Start replay') : tr('Sign in to replay')}{' '}
            <ArrowRight className="i" />
          </button>
          {error && (
            <p role="alert" className="down">
              {tr(error)}
            </p>
          )}
        </form>
        <section className="card replay-saved">
          <h2>{tr('Saved replays')}</h2>
          {!owner ? (
            <p className="dim">{tr('Sign in to save your trades and resume a replay.')}</p>
          ) : saved.isError ? (
            <button className="link" onClick={() => saved.refetch()}>
              {tr('Reload saved replays')}
            </button>
          ) : !saved.data ? (
            <p>{tr('Loading…')}</p>
          ) : !saved.data.length ? (
            <p className="dim">
              {tr(
                'Your sessions will appear here. Pause to save your place, or step through the chart one day at a time.',
              )}
            </p>
          ) : (
            saved.data.map((s) => (
              <button className="spread" key={s.id} disabled={busy} onClick={() => load(s.id)}>
                <span className="row">
                  <Mark symbol={s.symbol} />
                  <span>
                    <b>{s.symbol}</b>
                    <small>{replayDate(Date.parse(s.start))}</small>
                  </span>
                </span>
                <span className="row">
                  <small>
                    {s.cursor + 1 === s.length
                      ? tr('Finished')
                      : tr('Session ') + (s.cursor + 1) + ' / ' + s.length}
                  </small>
                  <ArrowRight className="i" />
                </span>
              </button>
            ))
          )}
        </section>
      </div>
    </div>
  )
}

type PlayerProps = { initial: ReplaySession; notify: ReplayProps['notify']; close: () => void }
function Player({ initial, close, notify }: PlayerProps) {
  const tr = useText()

  const [session, update] = useState(initial)
  const [cursor, seek] = useState(initial.cursor)
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [comparing, compare] = useState(true)
  const [saveError, fail] = useState('')
  const [leaving, leave] = useState(false)
  const { bars, cash, shares, symbol, trades, id } = session
  const end = bars.length - 1
  const bar = bars[cursor]
  const shown = bars.slice(0, cursor + 1)
  const value = cash + shares * bar.price
  const benchmark = bar.benchmark / bars[0].benchmark - 1
  const accountReturn = value / initialCash - 1
  const lastSaved = useRef(initial.cursor)
  const endpoint = 'replays/' + id

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => seek((i) => Math.min(end, i + 1)), 1000 / speed)
    const pauseHidden = () => {
      if (document.hidden) play(false)
    }
    document.addEventListener('visibilitychange', pauseHidden)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', pauseHidden)
    }
  }, [playing, speed, end])
  useEffect(() => {
    if (cursor === end) play(false)
  }, [cursor, end])
  async function save(day: number) {
    if (lastSaved.current >= day) return
    const result = await api<{ cursor: number }>(endpoint, { cursor: day })
    if (result.cursor > day)
      throw new Error(tr('Replay advanced in another tab. Reopen it from Saved replays.'))
    lastSaved.current = Math.max(lastSaved.current, result.cursor)
    fail('')
  }
  useEffect(() => {
    if (playing || leaving || cursor <= lastSaved.current) return
    const timer = setTimeout(() => {
      void save(cursor).catch((e) => fail(e.message))
    }, 300)
    return () => clearTimeout(timer)
  }, [cursor, playing, leaving])
  async function back() {
    play(false)
    leave(true)
    try {
      await save(cursor)
    } catch {
      notify(tr('Progress could not be saved. Completed trades are still saved.'))
    }
    await client.invalidateQueries({ queryKey: ['replays'] })
    close()
  }
  async function submit(order: ReplayOrder) {
    const next = await api<ReplaySession>(endpoint, { cursor, order })
    const fill = next.trades.find((t) => t.requestId === order.requestId)
    if (!fill) throw new Error(tr('Reopen this replay to check your trade.'))
    lastSaved.current = next.cursor
    seek(next.cursor)
    update(next)
    fail('')
    return fill
  }

  // Build each series only from days the player has seen, including portfolio
  // value at the end of each day. Cash earns zero interest.
  let held = 0,
    balance = initialCash,
    tradeIndex = 0
  const equity = shown.map(({ time, price }) => {
    while (tradeIndex < trades.length && trades[tradeIndex].quoteTime <= time) {
      const fill = trades[tradeIndex++]
      const delta = fill.side === 'Buy' ? fill.shares : -fill.shares
      held += delta
      balance -= delta * fill.price
    }
    return { time, price: balance + held * price }
  })
  const lines = comparing
    ? [
        { label: symbol, color: 'var(--blue)', points: normalize(shown) },
        { label: tr('Your return'), color: 'var(--green)', points: normalize(equity) },
        {
          label: tr('S&P 500'),
          color: 'var(--sp)',
          points: normalize(shown.map((b) => ({ time: b.time, price: b.benchmark }))),
        },
      ]
    : [{ label: symbol, color: 'var(--blue)', points: shown }]
  return (
    <div className="replay">
      <div className="intro spread">
        <div className="row">
          <h1>{tr('Historical replay')}</h1>
          <span className="badge">
            {cursor === end ? tr('Complete') : playing ? tr('Playing') : tr('Paused')}
          </span>
        </div>
        <button className="link" disabled={leaving} onClick={back}>
          <ArrowLeft size={16} />
          {tr('Replays')}
        </button>
      </div>
      <div className="replay-grid">
        <section className="card quote replay-chart">
          <div className="spread">
            <div className="row identity">
              <Mark symbol={symbol} />
              <div>
                <b>{symbol}</b>
                <small>{tr('Daily close · USD')}</small>
              </div>
            </div>
            <div className="right">
              <b className="replay-date">{replayDate(bar.time)}</b>
              <small>
                {tr('Session ')}
                {cursor + 1} / {bars.length}
              </small>
            </div>
          </div>
          <div className="spread priceline">
            <span className="price">{usd(bar.price)}</span>
            <div className="segment">
              {['Price', 'Returns'].map((s, i) => (
                <button className={comparing === !!i ? 'active' : ''} key={s} onClick={() => compare(!!i)}>
                  {tr(s)}
                </button>
              ))}
            </div>
          </div>
          {comparing && (
            <div className="legend">
              {lines.map((l) => (
                <span key={l.label} style={seriesStyle(l.color)}>
                  {l.label} {percent(l.points.at(-1)!.price)}
                </span>
              ))}
            </div>
          )}
          {cursor > 0 ? (
            <Plot historical lines={lines} trades={trades} period="1Y" />
          ) : (
            <div className="chart replay-first center">
              <div>
                <h2>{tr('First trading day')}</h2>
                <p>{tr('Place a paper trade, play or step to reveal the next close.')}</p>
              </div>
            </div>
          )}
          <progress aria-label={tr('Trading days revealed')} value={cursor + 1} max={bars.length} />
          <div className="replay-controls spread">
            <div className="row">
              <button className="primary" disabled={cursor === end || leaving} onClick={() => play(!playing)}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
                {playing ? tr('Pause') : tr('Play')}
              </button>
              <button
                className="next-day"
                disabled={cursor === end || leaving}
                onClick={() => {
                  play(false)
                  seek((i) => Math.min(i + 1, end))
                }}
              >
                <StepForward size={16} />
                {tr('Next day')}
              </button>
            </div>
            <div className="segment">
              {[1, 5, 20].map((v) => (
                <button
                  key={v}
                  aria-pressed={speed === v}
                  className={speed === v ? 'active' : ''}
                  onClick={() => setSpeed(v)}
                >
                  {v}×
                </button>
              ))}
            </div>
          </div>
          <small>
            {cursor === end
              ? tr('End of the available history. Your return includes any shares still held.')
              : speed +
                tr(speed === 1 ? ' trading day' : ' trading days') +
                tr(' per second. Playback pauses when you use the order ticket.')}
          </small>
          <div className="stats">
            <Metric label={tr('Replay value')}>{usd(value)}</Metric>
            <Metric label={tr('Your return')}>
              <Change value={value - initialCash} base={initialCash} />
            </Metric>
            <Metric label={tr('S&P 500')}>{percent(benchmark)}</Metric>
            <Metric label={tr('Difference')}>{((accountReturn - benchmark) * 100).toFixed(2)} pp</Metric>
          </div>
          {saveError && (
            <p role="alert" className="down">
              {tr(saveError)}
            </p>
          )}
        </section>
        <Trade
          feed="replay"
          quote={{ symbol, price: bar.price, time: bar.time, reason: '' }}
          replay={{ pause: () => play(false), submit }}
          stale={leaving}
          cash={cash}
          owned={shares}
          authenticated
          login={() => {}}
          notify={notify}
        />
      </div>
      <section className="card bottom">
        <h2>{tr('Replay trades')}</h2>
        {!trades.length ? (
          <div className="empty">{tr('Your trades for this replay will appear here.')}</div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>{tr('Date')}</th>
                  <th>{tr('Side')}</th>
                  <th>{tr('Shares')}</th>
                  <th>{tr('Day close')}</th>
                  <th>{tr('Total')}</th>
                </tr>
              </thead>
              <tbody>
                {[...trades].reverse().map((t) => (
                  <tr key={t.requestId}>
                    <td>{replayDate(t.quoteTime)}</td>
                    <td>
                      <span className={'tag ' + (t.side === 'Buy' ? 'gain' : 'loss')}>{tr(t.side)}</span>
                    </td>
                    <td>{t.shares}</td>
                    <td>{usd(t.price)}</td>
                    <td>{usd(t.price * t.shares)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
