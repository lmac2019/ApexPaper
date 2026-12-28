import { useState } from 'react'
import { useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { api, client } from './api'
import { useText } from './i18n'
import { Modal, Pair } from './ui'
import { cadStart, type CadBook } from '../cad'
import type { Instrument, Quote } from '../shared'
import './cad.css'
const money = (n: number) =>
  'C$' + (n / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const quotes = (symbol: string) => ({
  queryKey: ['cadQuote', symbol],
  queryFn: () => api<Quote>('cad/quote?symbol=' + encodeURIComponent(symbol)),
  refetchInterval: 30000,
})
type Review = {
  symbol: string
  price: number
  quantity: number
  fee: number
  version: number
  requestId: string
}

export function Cad({ owner, login }: { owner?: string; login: () => void }) {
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
          'Independent paper account · TSX stocks and ETFs only. Enter fees manually until RBC pricing is verified. No bank connection.',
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
        <Desk b={b} owner={owner} />
      )}
    </section>
  )
}
function Desk({ b, owner }: { b: CadBook; owner: string }) {
  const tr = useText()
  const [symbol, pick] = useState('RY.TO'),
    [input, type] = useState(''),
    [term, search] = useState(''),
    [shares, setShares] = useState('1'),
    [commission, setFee] = useState(''),
    [sell, side] = useState(false),
    [review, set] = useState<Review | null>(null),
    [message, say] = useState('')
  const find = useQuery({
    queryKey: ['cadSearch', term],
    enabled: !!term,
    queryFn: () => api<Instrument[]>('cad/search?q=' + encodeURIComponent(term)),
  })
  const stock = useQuery(quotes(symbol))
  const marks = useQueries({ queries: b.holdings.map((p) => quotes(p.symbol)) })
  const total = marks.every((r) => r.data && !r.isError)
    ? b.holdings.reduce((n, p, i) => n + p.shares * marks[i].data!.price, b.cash)
    : null
  const q = stock.isError ? undefined : stock.data
  const held = b.holdings.find((p) => p.symbol === symbol)?.shares ?? 0
  const qty = Number(shares) * (sell ? -1 : 1),
    fee = Math.round(Number(commission) * 100)
  const valid =
    /^[1-9]\d{0,6}$/.test(shares) &&
    Number(shares) <= 1000000 &&
    /^\d{1,4}(\.\d{1,2})?$/.test(commission) &&
    fee <= 100000
  const cash = b.cash - qty * (q?.price ?? 0) - fee
  const trade = useMutation({
    mutationFn: (order: Review) => api('cad/trade', order),
    onSuccess: () => {
      say(tr('Paper trade filled.'))
      setFee('')
      setShares('1')
    },
    onError: (e) => say(e.message),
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
    setFee('')
    say('')
    setShares('1')
  }
  const exact = term.toUpperCase().replace(/\.TO$/, '')
  const direct = /^[A-Z][A-Z0-9-]{0,11}$/.test(exact) ? exact + '.TO' : ''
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
      <div className="cadCols">
        <div className="card">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              search(input.trim())
            }}
          >
            <label>
              {tr('TSX ticker or company')}
              <input
                placeholder="RY, XEQT, Shopify"
                maxLength={60}
                value={input}
                onChange={(e) => type(e.target.value)}
              />
            </label>
            <button className="link">{tr('Search')}</button>
          </form>
          {term ? (
            <div>
              {direct && (
                <button className="link" onClick={() => choose(direct)}>
                  {tr('Try ticker')} {direct}
                </button>
              )}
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
              {['RY.TO', 'XEQT.TO', 'VFV.TO', 'SHOP.TO'].map((s) => (
                <button key={s} onClick={() => choose(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          <h2>
            {symbol} · {q ? money(q.price) : '—'}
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
                  setFee('')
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
          <label>
            {tr('Total broker fees (CAD)')}
            <input
              placeholder={tr('Enter 0 for a free trade')}
              inputMode="decimal"
              value={commission}
              onChange={(e) => setFee(e.target.value)}
            />
          </label>
          <small>{tr('Include only direct charges. Fund expenses are already reflected in prices.')}</small>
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
                fee,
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
                  {marks[i].data ? money(p.shares * marks[i].data!.price) : '—'} →
                </button>
              </Pair>
            ))}
          </div>
          <div className="card">
            <h2>{tr('Recent trades')}</h2>
            {!b.history.length
              ? '—'
              : b.history.map((f) => (
                  <div className="cadFill" key={f.id}>
                    <strong>
                      {tr(f.quantity > 0 ? 'Buy' : 'Sell')} {Math.abs(f.quantity)} {f.symbol} ·{' '}
                      {money(f.price)}
                    </strong>
                    <br />
                    <small>
                      {new Date(f.created).toLocaleString()} · {tr('Fees paid')} {money(f.fee)}
                    </small>
                  </div>
                ))}
          </div>
        </div>
      </div>
      {review && (
        <Modal title={tr('Review order')} busy={trade.isPending} close={() => set(null)}>
          <h2>
            {tr(review.quantity > 0 ? 'Buy' : 'Sell')} {Math.abs(review.quantity)} {review.symbol}
          </h2>
          <Pair label={tr('Price')}>{money(review.price)}</Pair>
          <Pair label={tr('Total broker fees (CAD)')}>{money(review.fee)}</Pair>
          <Pair label={tr('Cash change')}>{money(-review.price * review.quantity - review.fee)}</Pair>
          <button className="primary" disabled={trade.isPending} onClick={() => trade.mutate(review)}>
            {tr('Confirm paper order')}
          </button>
        </Modal>
      )}
    </>
  )
}
