import { useState } from 'react'
import { useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { Chart } from './Chart'
import { api, client, quoteOptions } from './api'
import { useText } from './i18n'
import { Modal, Pair } from './ui'
import { cadStart, settleUsd, usListing, type CadBook } from '../cad'
import { usd, type Period, type Instrument, type Quote } from '../shared'
import './cad.css'
const money = (n: number) =>
  'C$' + (n / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const priceLabel = (symbol: string, cents: number) => (usListing(symbol) ? 'US' + usd(cents) : money(cents))
function marketValue(q: Quote | undefined, shares: number) {
  if (!q || q.marketState === 'unsupported') return null
  if (!usListing(q.symbol)) return q.price * shares
  return q.fx ? Math.round((q.price * shares * q.fx.rate) / 10000) : null
}
type Polling = { auto: boolean; toggleAuto: () => void }
type Review = {
  symbol: string
  price: number
  quantity: number
  rate?: number
  fee: number
  change: number
  version: number
  requestId: string
}

export function Cad({ owner, login, auto, toggleAuto }: Polling & { owner?: string; login: () => void }) {
  const tr = useText()
  const key = ['cad', owner]
  const account = useQuery({
    queryKey: key,
    queryFn: () => api<{ account: CadBook | null }>('cad'),
    enabled: !!owner,
  })
  const open = useMutation({
    mutationFn: () => api('cad/open', {}),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  })
  const b = account.data?.account
  return (
    <section className="cad">
      <h1>RBC GoSmart · {tr('CAD simulator')}</h1>
      <p>
        {tr(
          'Canadian and US stocks and ETFs. US trades convert to CAD on each buy and sell. Fees are estimates.',
        )}
      </p>
      {!owner ? (
        <button className="primary" onClick={login}>
          {tr('Sign in')}
        </button>
      ) : account.isError ? (
        <button onClick={() => account.refetch()}>{tr('Retry')}</button>
      ) : !account.data ? (
        '…'
      ) : !b ? (
        <div className="card">
          <small>{tr('Starting cash')}</small>
          <h2>{money(cadStart)}</h2>
          <p>
            {tr(
              'One private CAD account per login. Your USD portfolio stays separate. Only regular-session orders are supported.',
            )}
          </p>
          <button className="primary" disabled={open.isPending} onClick={() => open.mutate()}>
            {tr('Open paper account')}
          </button>
          {open.error?.message}
        </div>
      ) : (
        <Desk auto={auto} toggleAuto={toggleAuto} b={b} owner={owner} />
      )}
    </section>
  )
}
function Desk({ b, owner, auto, toggleAuto }: Polling & { b: CadBook; owner: string }) {
  const tr = useText()
  const [symbol, pick] = useState('RY.TO'),
    [input, type] = useState(''),
    [term, search] = useState(''),
    [shares, setShares] = useState('1'),
    [sell, side] = useState(false),
    [review, set] = useState<Review | null>(null),
    [message, say] = useState('')
  const find = useQuery({
    queryKey: ['cadSearch', term],
    enabled: !!term,
    queryFn: () => api<Instrument[]>('cad/search?q=' + encodeURIComponent(term)),
  })
  const [period, setPeriod] = useState<Period>('1D')
  const [selected, setSelected] = useState<string[]>([])
  const stock = useQuery({
    ...quoteOptions('cad', symbol, period),
    refetchInterval: (q) => (auto && q.state.data?.marketState !== 'closed' ? 15000 : false),
  })
  const save = useMutation({
    mutationFn: (symbol: string) => api('cad/favorite', { symbol, save: !b.favorites.includes(symbol) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['cad', owner] }),
    onError: (e) => say(e.message),
  })
  const marks = useQueries({ queries: b.holdings.map((p) => quoteOptions('cad', p.symbol)) })
  const values = b.holdings.map((p, i) => (marks[i].isError ? null : marketValue(marks[i].data, p.shares)))
  const total = values.some((v) => v === null)
    ? null
    : values.reduce<number>((sum, v) => sum + (v ?? 0), b.cash)
  const q = stock.isError ? undefined : stock.data
  const held = b.holdings.find((p) => p.symbol === symbol)?.shares ?? 0
  const qty = Number(shares) * (sell ? -1 : 1)
  const amount = Math.abs(qty) * (q?.price ?? 0)
  const us = usListing(symbol)
  const valid =
    /^[1-9]\d{0,6}$/.test(shares) &&
    Math.abs(qty) <= 1000000 &&
    amount > 0 &&
    (us ? q?.currency === 'USD' && !!q.fx && amount <= 10_000_000_000 : q?.currency === 'CAD')
  const settlement = valid && us ? settleUsd(amount, q!.fx!.rate, sell) : { total: amount, fee: 0 }
  const change = sell ? settlement.total : -settlement.total
  const cash = b.cash + change
  const trade = useMutation({
    mutationFn: ({ fee, change, ...order }: Review) => api('cad/trade', order),
    onSuccess: () => {
      say(tr('Paper trade filled.'))
      setShares('1')
    },
    onError: (e) => say(tr(e.message)),
    onSettled: async () => {
      set(null)
      await Promise.all([client.invalidateQueries({ queryKey: ['cad', owner] }), stock.refetch()])
    },
  })
  function choose(s: string) {
    pick(s)
    search('')
    type('')
    side(false)
    say('')
    setShares('1')
  }
  const exact = term.toUpperCase()
  const direct = /^[A-Z][A-Z0-9-]{0,11}$/.test(exact)
    ? [exact + '.TO', exact]
    : /^[A-Z0-9][A-Z0-9-]{0,17}\.(TO|NE|CN|V)$/.test(exact)
      ? [exact]
      : []
  return (
    <>
      <div className="card cadStats">
        {[
          [tr('Portfolio value'), total === null ? '—' : money(total)],
          [tr('Available cash'), money(b.cash)],
          [tr('Fees paid'), money(b.fees)],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <h2>{value}</h2>
          </div>
        ))}
      </div>
      {b.favorites.length > 0 && (
        <div className="cadPicks">
          <strong>{tr('Watchlist')}</strong>
          {b.favorites.map((s) => (
            <button key={s} onClick={() => choose(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {q?.points?.length ? (
        <Chart
          key={symbol}
          feed="cad"
          q={q}
          pending={[]}
          trades={b.history
            .filter((f) => f.symbol === symbol)
            .map((f) => ({ ...f, side: f.quantity > 0 ? 'Buy' : 'Sell', shares: Math.abs(f.quantity) }))}
          period={period}
          setPeriod={setPeriod}
          selected={selected}
          toggleComparison={(s) =>
            setSelected((prev) => (prev.includes(s) ? prev.filter((v) => v !== s) : [...prev, s]))
          }
          polling={auto}
          toggle={() => {
            toggleAuto()
            if (!auto) void stock.refetch()
          }}
          checkedAt={stock.dataUpdatedAt}
          checking={stock.isFetching}
          refresh={() => stock.refetch()}
          stale={stock.isError}
          saved={b.favorites.includes(symbol)}
          onSave={(s) => {
            if (!save.isPending) save.mutate(s)
          }}
        />
      ) : null}
      <div className="cadCols">
        <div className="card">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              search(input.trim())
            }}
          >
            <label>
              {tr('Canadian or US ticker or company')}
              <input
                placeholder="RY.TO, ANTH.NE, AAPL"
                maxLength={60}
                value={input}
                onChange={(e) => type(e.target.value)}
              />
            </label>
            <button className="link">{tr('Search')}</button>
          </form>
          {term ? (
            <div>
              {direct
                .filter((s) => !find.data?.some((r) => r.symbol === s))
                .map((direct) => (
                  <button key={direct} className="link" onClick={() => choose(direct)}>
                    {tr('Try ticker')} {direct}
                  </button>
                ))}
              {find.data?.map((r) => (
                <div key={r.symbol}>
                  <button className="link" onClick={() => choose(r.symbol)}>
                    {r.symbol} · {r.name}
                  </button>
                </div>
              ))}
              {find.isFetching ? '…' : !find.data?.length ? <p>{tr('No matching companies.')}</p> : null}
            </div>
          ) : (
            <div className="cadPicks">
              {['RY.TO', 'XEQT.TO', 'VFV.TO', 'SHOP.TO', 'AAPL', 'SPY'].map((s) => (
                <button key={s} onClick={() => choose(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          <h2>
            {symbol} · {q ? priceLabel(symbol, q.price) : '—'}
          </h2>
          {q ? (
            <>
              <p>{q.name}</p>
              <small>
                {new Date(q.time).toLocaleString()} · {q.eligible ? tr('Open') : tr(q.reason || 'Closed')}
              </small>
            </>
          ) : (
            stock.error?.message
          )}
          <button className="link" onClick={() => stock.refetch()}>
            {tr('Refresh')}
          </button>
          <div className="cadPicks">
            {[false, true].map((v) => (
              <button
                key={String(v)}
                aria-pressed={v === sell}
                onClick={() => {
                  side(v)
                }}
              >
                {tr(v ? 'Sell' : 'Buy')}
              </button>
            ))}
          </div>
          <label>
            {tr('Shares')} ({tr('Held')} {held})
            <input inputMode="numeric" value={shares} onChange={(e) => setShares(e.target.value)} />
          </label>
          {q?.fx && (
            <small>
              USD/CAD · {(q.fx.rate / 10000).toFixed(4)} · {q.fx.date}
              <br />
              {tr('Bank of Canada reference rate. Actual rates vary.')}
            </small>
          )}
          {valid && <Pair label={tr('Estimated FX fee')}>{money(settlement.fee)}</Pair>}
          {q && valid && <Pair label={tr('Cash after trade')}>{money(cash)}</Pair>}
          <button
            className="primary"
            disabled={!q?.eligible || !valid || cash < 0 || held + qty < 0 || trade.isPending}
            onClick={() =>
              q &&
              set({
                symbol,
                price: q.price,
                quantity: qty,
                fee: settlement.fee,
                change,
                rate: q.fx?.rate,
                version: b.version,
                requestId: crypto.randomUUID(),
              })
            }
          >
            {tr('Review order')}
          </button>
          {message && <p role="status">{message}</p>}
        </div>
        <div>
          <div className="card">
            <h2>{tr('Holdings')}</h2>
            {!b.holdings.length && <p>{tr('No holdings yet.')}</p>}
            {b.holdings.map((p, i) => (
              <Pair key={p.symbol} label={p.shares + ' × ' + p.symbol}>
                <button className="link" onClick={() => choose(p.symbol)}>
                  {values[i] !== null ? money(values[i]) : '—'} →
                </button>
              </Pair>
            ))}
          </div>
          <div className="card">
            <h2>{tr('Recent trades')}</h2>
            {!b.history.length
              ? '—'
              : b.history.map((f) => (
                  <button className="cadFill" key={f.id} onClick={() => choose(f.symbol)}>
                    <strong>
                      {tr(f.quantity > 0 ? 'Buy' : 'Sell')} {Math.abs(f.quantity)} {f.symbol} ·{' '}
                      {priceLabel(f.symbol, f.price)}
                    </strong>
                    <br />
                    <small>
                      {new Date(f.created).toLocaleString()} · {tr('Fees paid')} {money(f.fee)}
                    </small>
                  </button>
                ))}
          </div>
        </div>
      </div>
      {review && (
        <Modal title={tr('Review order')} busy={trade.isPending} close={() => set(null)}>
          <h2>
            {tr(review.quantity > 0 ? 'Buy' : 'Sell')} {Math.abs(review.quantity)} {review.symbol}
          </h2>
          <Pair label={tr('Price')}>{priceLabel(review.symbol, review.price)}</Pair>
          {review.rate && <Pair label="USD/CAD">{(review.rate / 10000).toFixed(4)}</Pair>}
          <Pair label={tr('Estimated FX fee')}>{money(review.fee)}</Pair>
          <Pair label={tr('Cash change')}>{money(review.change)}</Pair>
          <button className="primary" disabled={trade.isPending} onClick={() => trade.mutate(review)}>
            {tr('Confirm paper order')}
          </button>
        </Modal>
      )}
    </>
  )
}
