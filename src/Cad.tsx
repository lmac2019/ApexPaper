import { TotalChart } from './TotalChart'
import { List } from './List'
import { refreshDelay } from './marketCalendar'
import { Analyze, type BrowsePosition } from './Analyze'
import { useListings } from './discovery'
import { useEffect, useState } from 'react'
import { useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { Chart } from './Chart'
import { api, client, quoteOptions } from './api'
import { useText } from './i18n'
import { Modal, Pair } from './ui'
import { cadDayChange, cadStart, settleUsd, usListing, type CadBook } from '../cad'
import {
  usd,
  percent,
  type RankedStock,
  type Side,
  type Period,
  type Instrument,
  type Quote,
} from '../shared'
import './cad.css'
const money = (n: number) =>
  'C$' + (n / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const priceLabel = (symbol: string, cents: number) => (usListing(symbol) ? 'US' + usd(cents) : money(cents))
function marketValue(q: Quote | undefined, shares: number) {
  if (!q || q.marketState === 'unsupported') return null
  if (!usListing(q.symbol)) return q.price * shares
  return q.fx ? Math.round((q.price * shares * q.fx.rate) / 10000) : null
}
export type CadPage = 'Markets' | 'Analyze' | 'Portfolio' | 'History'
type Polling = { page: CadPage; go: (page: CadPage) => void; auto: boolean; toggleAuto: () => void }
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

export function Cad({
  owner,
  login,
  auto,
  toggleAuto,
  page,
  go,
}: Polling & { owner?: string; login: () => void }) {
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
    <section className="cad" data-page={page}>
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
        <Desk go={go} page={page} auto={auto} toggleAuto={toggleAuto} b={b} owner={owner} />
      )}
    </section>
  )
}
function Desk({ b, owner, auto, toggleAuto, page, go }: Polling & { b: CadBook; owner: string }) {
  const tr = useText()
  const [symbol, pick] = useState('RY.TO'),
    [input, type] = useState(''),
    [term, search] = useState(''),
    [shares, setShares] = useState('1'),
    [sell, side] = useState(false),
    [review, set] = useState<Review | null>(null),
    [message, say] = useState('')
  const [venue, setVenue] = useState<'cad' | 'market'>('cad')
  const find = useQuery({
    queryKey: ['cadSearch', venue, term],
    enabled: !!term,
    queryFn: () =>
      api<Instrument[]>(
        (venue === 'cad' ? 'cad/search?q=' : 'search?feed=market&q=') + encodeURIComponent(term),
      ),
  })
  const [resume, setResume] = useState<BrowsePosition>()
  const [quick, setQuick] = useState(false)
  useEffect(() => {
    setQuick(false)
    set(null)
    say('')
  }, [page])
  const markets = page === 'Markets'
  const [showTotal, setTotal] = useState(false)
  const ranking = useQuery({
    queryKey: ['cadActive'],
    enabled: page === 'Analyze' || markets,
    refetchInterval: () => refreshDelay('cad', auto && markets),
    queryFn: () => api<RankedStock[]>('cad/active'),
    staleTime: 60000,
  })
  const listings = useListings(ranking.data ?? [], true, true)
  const [period, setPeriod] = useState<Period>('1D')
  const [selected, setSelected] = useState<string[]>([])
  const stock = useQuery({
    ...quoteOptions('cad', symbol, markets ? period : '1D'),
    enabled: (markets && !showTotal) || quick,
    refetchInterval: () => refreshDelay(usListing(symbol) ? 'market' : 'cad', auto),
  })
  const save = useMutation({
    mutationFn: (symbol: string) => api('cad/favorite', { symbol, save: !b.favorites.includes(symbol) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['cad', owner] }),
    onError: (e) => say(e.message),
  })
  const monitored = [
    ...new Set([
      ...b.holdings.map((p) => p.symbol),
      ...b.history
        .filter((f) => f.quantity < 0 && Date.now() - f.quoteTime < 7 * 86400000)
        .map((f) => f.symbol),
    ]),
  ]
  const marks = useQueries({
    queries: monitored.map((id) => ({
      ...quoteOptions('cad', id),
      refetchInterval: () => refreshDelay(usListing(id) ? 'market' : 'cad', auto),
    })),
  })
  const prices = new Map<string, Quote>()
  marks.forEach((m, i) => {
    if (m.data && !m.isError) prices.set(monitored[i], m.data)
  })
  const watched = useQueries({
    queries: (markets ? b.favorites.filter((s) => !monitored.includes(s)) : []).map((id) => ({
      ...quoteOptions('cad', id),
      refetchInterval: () => refreshDelay(usListing(id) ? 'market' : 'cad', auto),
    })),
  })
  const listPrices = new Map(prices)
  watched.forEach((r) => {
    if (r.data && !r.isError) listPrices.set(r.data.symbol, r.data)
  })
  const values = b.holdings.map((p, i) => (marks[i].isError ? null : marketValue(marks[i].data, p.shares)))
  const total = values.some((v) => v === null)
    ? null
    : values.reduce<number>((sum, v) => sum + (v ?? 0), b.cash)
  const daily = prices.size === monitored.length ? cadDayChange(b, prices, total) : null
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
      setQuick(false)
      say(tr('Paper trade filled.'))
      setShares('1')
    },
    onError: (e) => say(tr(e.message)),
    onSettled: async () => {
      set(null)
      await Promise.all([client.invalidateQueries({ queryKey: ['cad', owner] }), stock.refetch()])
    },
  })
  function choose(s: string, action?: Side) {
    setTotal(false)
    if (!action) go('Markets')
    setQuick(!!action)
    setPeriod('1D')
    pick(s)
    search('')
    type('')
    side(action === 'Sell')
    say('')
    setShares('1')
  }
  const exact = term.toUpperCase()
  const direct =
    venue === 'market'
      ? /^[A-Z][A-Z0-9-]{0,11}$/.test(exact)
        ? [exact]
        : []
      : /^[A-Z][A-Z0-9-]{0,11}$/.test(exact)
        ? [exact + '.TO']
        : /^[A-Z0-9][A-Z0-9-]{0,17}\.(TO|NE|CN|V)$/.test(exact)
          ? [exact]
          : []
  const ticket = (
    <>
      {' '}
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
    </>
  )
  const holdings = (
    <div className="card">
      <h2>{tr('Holdings')}</h2>
      {!b.holdings.length && <p>{tr('No holdings yet.')}</p>}
      {b.holdings.map((p, i) => {
        const value = values[i]
        const gain = value === null ? null : value - p.basis
        return (
          <div className="cadPosition" key={p.symbol}>
            <button className="link" onClick={() => choose(p.symbol)}>
              {p.symbol} · {p.shares} {tr('Shares')}
            </button>
            <strong>{value === null ? '—' : money(value)}</strong>
            <small>
              {tr('Cost basis')} {money(p.basis)}
            </small>
            <span className={gain === null ? '' : gain >= 0 ? 'up' : 'down'}>
              {gain === null ? '—' : money(gain) + ' (' + percent(gain / p.basis) + ')'}
            </span>
            <div className="listing-actions">
              {(['Buy', 'Sell'] as const).map((action) => (
                <button
                  key={action}
                  className={action === 'Buy' ? 'browse-buy' : 'browse-buy browse-sell'}
                  aria-label={tr(action) + ' ' + p.symbol}
                  onClick={() => choose(p.symbol, action)}
                >
                  {tr(action)}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
  const history = (
    <div className="card">
      <div className="spread">
        <h2>{tr(markets ? 'Recent trades' : 'History')}</h2>
        <button className="link" onClick={() => go(page === 'History' ? 'Portfolio' : 'History')}>
          {tr(page === 'History' ? 'Portfolio' : 'History')} →
        </button>
      </div>
      {!b.history.length
        ? '—'
        : (markets ? b.history.slice(0, 5) : b.history).map((f) => (
            <button className="cadFill" key={f.id} onClick={() => choose(f.symbol)}>
              <strong>
                {tr(f.quantity > 0 ? 'Buy' : 'Sell')} {Math.abs(f.quantity)} {f.symbol} ·{' '}
                {priceLabel(f.symbol, f.price)}
              </strong>
              <br />
              <small>
                {new Date(f.created).toLocaleString()} · {tr('Fees paid')} {money(f.fee)} ·{' '}
                {tr('Cash change')} {money(f.quantity > 0 ? -f.settled : f.settled)}
              </small>
              {f.realized !== null && (
                <div className={f.realized >= 0 ? 'up' : 'down'}>
                  {tr('Realized P&L')} {money(f.realized)}
                </div>
              )}
            </button>
          ))}
    </div>
  )
  return (
    <>
      <div className="card cadStats">
        {[
          [tr('Portfolio value'), total === null ? '—' : money(total)],
          [
            tr('Total return'),
            total === null ? '—' : money(total - cadStart) + ' (' + percent(total / cadStart - 1) + ')',
          ],
          [
            tr('Day change'),
            daily === null || total === null
              ? '—'
              : money(daily) + (total > daily ? ' (' + percent(daily / (total - daily)) + ')' : ''),
          ],
          [tr('Available cash'), money(b.cash)],
          [tr('Fees paid'), money(b.fees)],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <h2>{value}</h2>
          </div>
        ))}
      </div>
      {page === 'Analyze' && (
        <Analyze
          {...listings}
          feed="market"
          refreshing={ranking.isFetching}
          failed={ranking.isError}
          refresh={() => ranking.refetch()}
          resume={resume}
          select={(id, pos) => {
            setResume(pos)
            choose(id)
          }}
          save={(id) => save.mutate(id)}
          portfolio={{ cash: b.cash, positions: b.holdings, favorites: b.favorites, trades: [] }}
          accountStale={false}
          authenticated
          login={() => {}}
          notify={say}
          cadTrade={choose}
        />
      )}
      {page === 'Portfolio' && (
        <>
          {holdings}
          <FxCosts />
          {history}
        </>
      )}
      {page === 'History' && history}
      {markets && (
        <>
          <div className="layout">
            <List
              owner={owner}
              account="cad"
              auto={auto}
              total={total}
              onTotal={() => {
                setTotal(true)
                setPeriod('1D')
                window.scrollTo({ top: 0 })
              }}
              {...listings}
              symbol={showTotal ? 'Total' : symbol}
              favorites={b.favorites}
              prices={listPrices}
              select={(id) => choose(id)}
              save={(id) => save.mutate(id)}
              analyze={() => go('Analyze')}
              status={
                ranking.isPending
                  ? tr('Loading stocks…')
                  : ranking.isError
                    ? tr('Ranking unavailable. Try searching by symbol.')
                    : ''
              }
            />
            {showTotal ? (
              <TotalChart
                account="cad"
                ledger={{
                  trades: b.history.map((f) => ({
                    ...f,
                    side: f.quantity > 0 ? 'Buy' : 'Sell',
                    shares: Math.abs(f.quantity),
                  })),
                }}
                value={total}
                daily={daily}
                period={period}
                setPeriod={setPeriod}
                selected={selected}
                toggleComparison={(s) =>
                  setSelected((prev) => (prev.includes(s) ? prev.filter((v) => v !== s) : [...prev, s]))
                }
                auto={auto}
                toggle={toggleAuto}
                refresh={() => {
                  marks.forEach((r) => void r.refetch())
                  void client.invalidateQueries({ queryKey: ['cad', owner] })
                }}
              />
            ) : q?.points?.length ? (
              <Chart
                key={symbol}
                feed="cad"
                q={q}
                pending={[]}
                trades={b.history
                  .filter((f) => f.symbol === symbol)
                  .map((f) => ({
                    ...f,
                    side: f.quantity > 0 ? 'Buy' : 'Sell',
                    shares: Math.abs(f.quantity),
                  }))}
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
            ) : (
              <div className="card quote empty">{stock.error?.message ?? tr('Loading chart…')}</div>
            )}
          </div>
          <div className="cadCols">
            <div className="card">
              <div className="cadPicks" role="group" aria-label={tr('Trading market')}>
                {(['cad', 'market'] as const).map((v) => (
                  <button key={v} aria-pressed={venue === v} onClick={() => setVenue(v)}>
                    {tr(v === 'cad' ? 'Canada · CAD' : 'US · USD + FX')}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  search(input.trim())
                }}
              >
                <label>
                  {tr('Search symbol or company')}
                  <input
                    placeholder={venue === 'cad' ? 'RY.TO, ANTH.NE' : 'AAPL, SPY'}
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
                  {find.isError ? (
                    tr('Search unavailable.')
                  ) : find.isFetching ? (
                    '…'
                  ) : !find.data?.length ? (
                    <p>{tr('No matching companies.')}</p>
                  ) : null}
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
              {!showTotal && ticket}
              <FxCosts />
            </div>
            <div>
              {holdings}
              {history}
            </div>
          </div>
        </>
      )}
      {quick && !review && (
        <Modal title={tr(sell ? 'Sell' : 'Buy') + ' · ' + symbol} close={() => setQuick(false)}>
          <div className="cadQuick">{ticket}</div>
        </Modal>
      )}
      {message && !markets && !quick && <p role="status">{message}</p>}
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

function FxCosts() {
  const tr = useText()
  const [amount, setAmount] = useState('1000')
  const cents = Math.round(Number(amount) * 100)
  // Spread is quoted per USD, independent of the reference FX rate.
  const spread =
    /^\d+(\.\d{0,2})?$/.test(amount) && cents > 0 && cents <= 10000000000
      ? settleUsd(cents, 10000, false)
      : null
  return (
    <details className="cadFx">
      <summary>{tr('Compare US currency conversion costs')}</summary>
      <label>
        {tr('Trade amount (USD)')}
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {spread ? (
        <>
          <Pair label={tr('Spread per US$1')}>C${(spread.points / 10000).toFixed(4)}</Pair>
          <Pair label={tr('Estimated one-way FX cost')}>{money(spread.fee)}</Pair>
          <Pair label={tr('Two conversions at the same USD amount')}>{money(2 * spread.fee)}</Pair>
        </>
      ) : (
        <p>{tr('Invalid order amount')}</p>
      )}
      <p>
        {tr('Actual rates vary. This excludes US regulatory charges and changes in price or exchange rate.')}
      </p>
      <a className="link" href="https://www.rbcdirectinvesting.com/pricing/" target="_blank" rel="noreferrer">
        {tr('RBC pricing')}
      </a>
    </details>
  )
}
