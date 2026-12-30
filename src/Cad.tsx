import { Records } from './Records'
import { ShareInput } from './Trade'
import { tradePeriod } from './equity'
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
import { createPortal } from 'react-dom'
import { Change, Metric, Modal, Pair, Search, MarketShortcuts, useChartNavigation } from './ui'
import { cadDayChange, cadStart, maxUsdShares, settleUsd, usListing, type CadBook } from '../cad'
import { usd, type Profile, type RankedStock, type Side, type Period, type Quote } from '../shared'
import './cad.css'
const money = (n: number) =>
  'C$' + (n / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const priceLabel = (symbol: string, cents: number) => (usListing(symbol) ? 'US' + usd(cents) : money(cents))
function marketValue(q: Quote | undefined, shares: number) {
  if (!q || q.marketState === 'unsupported') return null
  if (!usListing(q.symbol)) return q.price * shares
  return q.fx ? (q.price * shares * q.fx.rate) / 10000 : null
}
export type CadPage = 'Markets' | 'Analyze' | 'Portfolio' | 'History'
type Polling = {
  searchSlot: HTMLDivElement | null
  page: CadPage
  go: (page: CadPage) => void
  auto: boolean
  toggleAuto: () => void
}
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
  searchSlot,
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
    queryFn: () => api<{ account: CadBook | null }>('cad/ledger'),
    enabled: !!owner,
  })
  const open = useMutation({
    mutationFn: () => api('cad/open', {}),
    onSuccess: () => {
      client.setQueryData<Profile>(['me'], (old) => old && { ...old, hasCad: true })
      return client.invalidateQueries({ queryKey: key })
    },
  })
  const b = account.data?.account
  return (
    <section className="cad" data-page={page}>
      {!b && <h1>RBC GoSmart · {tr('CAD simulator')}</h1>}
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
        <Desk
          searchSlot={searchSlot}
          go={go}
          page={page}
          auto={auto}
          toggleAuto={toggleAuto}
          b={b}
          owner={owner}
        />
      )}
    </section>
  )
}
function Desk({ searchSlot, b, owner, auto, toggleAuto, page, go }: Polling & { b: CadBook; owner: string }) {
  const tr = useText()
  const [symbol, pick] = useState(() => {
      try {
        return localStorage.getItem('apex-cad-symbol') || 'RY.TO'
      } catch {
        return 'RY.TO'
      }
    }),
    [shares, setShares] = useState('1'),
    [sell, side] = useState(false),
    [review, set] = useState<Review | null>(null),
    [message, say] = useState('')
  const venue = usListing(symbol) ? 'market' : 'cad'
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
    queryKey: ['cadActive', venue],
    enabled: page === 'Analyze' || markets,
    refetchInterval: () => refreshDelay(venue, auto && markets),
    queryFn: () => api<RankedStock[]>(venue === 'cad' ? 'cad/active' : 'active?feed=market'),
    staleTime: 60000,
  })
  const listings = useListings(ranking.data ?? [], true, venue === 'cad')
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
  const focusChart = useChartNavigation(markets, !showTotal && stock.isPending)
  const monitored = [
    ...new Set([
      ...b.holdings.map((p) => p.symbol),
      ...(markets ? b.history.slice(0, 3).map((f) => f.symbol) : []),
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
    : values.reduce<number>((sum, v) => sum + Math.round(v ?? 0), b.cash)
  const daily = prices.size === monitored.length ? cadDayChange(b, prices, total) : null
  const q = stock.isError ? undefined : stock.data
  const held = b.holdings.find((p) => p.symbol === symbol)?.shares ?? 0
  const qty = Number(shares) * (sell ? -1 : 1)
  const amount = Math.abs(qty) * (q?.price ?? 0)
  const us = usListing(symbol)
  const max = sell
    ? Math.min(1_000_000, held)
    : !q?.price
      ? 0
      : us
        ? maxUsdShares(b.cash, q.price, q.fx?.rate ?? 0)
        : Math.min(1_000_000, Math.floor(b.cash / q.price))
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
  function switchVenue(next: 'market' | 'cad') {
    if (next === venue) return
    selectSymbol(next === 'market' ? 'AAPL' : 'RY.TO')
  }
  function choose(s: string, action?: Side, time?: number) {
    selectSymbol(s, action, time)
    if (!action) {
      focusChart()
      go('Markets')
    }
  }
  function selectSymbol(s: string, action?: Side, time?: number) {
    if (usListing(s) !== usListing(symbol)) {
      setSelected([])
      setResume(undefined)
    }
    setTotal(false)
    setQuick(!!action)
    setPeriod(tradePeriod(time))
    pick(s)
    try {
      localStorage.setItem('apex-cad-symbol', s)
    } catch {}
    set(null)
    side(action === 'Sell')
    say('')
    setShares('1')
  }
  const ledger = {
    trades: b.history.map((f) => ({
      ...f,
      side: (f.quantity > 0 ? 'Buy' : 'Sell') as Side,
      shares: Math.abs(f.quantity),
    })),
  }
  const totalChart = (
    <TotalChart
      account="cad"
      ledger={ledger}
      value={total}
      daily={daily}
      auto={auto}
      toggle={toggleAuto}
      refresh={() => {
        marks.forEach((r) => void r.refetch())
        void client.invalidateQueries({ queryKey: ['cad', owner] })
      }}
    />
  )
  const ticket = (id: string) => (
    <>
      {' '}
      <div className="spread">
        <h2>
          {tr('Trade ')}
          {symbol}
        </h2>
        <span className="dim">{q ? priceLabel(symbol, q.price) : '—'}</span>
      </div>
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
      <div className="segment">
        {[false, true].map((v) => (
          <button
            key={String(v)}
            className={v === sell ? 'active ' + (v ? 'sell' : 'buy') : ''}
            aria-pressed={v === sell}
            onClick={() => {
              side(v)
              setShares('1')
            }}
          >
            {tr(v ? 'Sell' : 'Buy')}
          </button>
        ))}
      </div>
      <small>{tr('GoSmart commission')} · C$0</small>
      <ShareInput id={id} input={shares} set={setShares} owned={held} max={max} />
      {valid && us && <Pair label={tr('USD order value')}>{priceLabel(symbol, amount)}</Pair>}
      {q?.fx && (
        <small>
          USD/CAD · {(q.fx.rate / 10000).toFixed(4)} · {q.fx.date}
          <br />
          {tr('Bank of Canada reference rate. Actual rates vary.')}
        </small>
      )}
      {valid && <Pair label={tr('Estimated FX fee')}>{money(settlement.fee)}</Pair>}
      {valid && <Pair label={tr(sell ? 'Est. proceeds' : 'Est. cost')}>{money(settlement.total)}</Pair>}
      {valid && Math.abs(qty) > max && (
        <p role="alert">{tr(sell ? 'Not enough shares.' : 'Insufficient cash.')}</p>
      )}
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
  const recordProps = {
    feed: 'cad' as const,
    portfolio: { ...ledger, cash: b.cash, positions: b.holdings, favorites: b.favorites },
    version: b.version,
    prices: new Map(
      [...prices].map(([id, q]) => [
        id,
        {
          ...q,
          price: marketValue(q, 1) ?? 0,
          previous: usListing(id) ? (q.previous * (q.fx?.previous ?? 0)) / 10000 : q.previous,
        },
      ]),
    ),
    select: (id: string, time?: number) => choose(id, undefined, time),
    cadTrade: choose,
    notify: say,
    accountStale: false,
  }
  const holdings = (
    <Records
      {...recordProps}
      key={page}
      home={markets}
      page="Portfolio"
      more={markets ? () => go('Portfolio') : undefined}
    />
  )
  const history = (
    <Records
      {...recordProps}
      page={markets ? 'Markets' : 'History'}
      more={page !== 'History' ? () => go('History') : undefined}
    />
  )
  return (
    <>
      {searchSlot &&
        createPortal(
          <Search key={venue} feed={venue} select={choose} switchFeed={() => switchVenue('market')} />,
          searchSlot,
        )}
      <div className="spread intro">
        <div className="row">
          <h1>{tr(page)}</h1>
          <span className="badge">GoSmart · CAD</span>
        </div>
        {markets && <MarketShortcuts total={showTotal} />}
        <div className="row summary cadStats">
          <Metric label={tr('Portfolio value')}>{total === null ? '—' : money(total)}</Metric>
          <Metric label={tr('Total return')}>
            {total === null ? '—' : <Change cad value={total - cadStart} base={cadStart} />}
          </Metric>
          <Metric label={tr('Day change')}>
            {daily === null || total === null || total <= daily ? (
              '—'
            ) : (
              <Change cad value={daily} base={total - daily} />
            )}
          </Metric>
          <Metric label={tr('Buying power')}>{money(b.cash)}</Metric>
        </div>
      </div>
      <div className="cad-context">
        {(markets || page === 'Analyze') && (
          <>
            <div className="cadPicks" role="group" aria-label={tr('Trading market')}>
              {(['cad', 'market'] as const).map((v) => (
                <button key={v} aria-pressed={venue === v} onClick={() => switchVenue(v)}>
                  {tr(v === 'cad' ? 'Canada · CAD' : 'US · USD + FX')}
                </button>
              ))}
            </div>
            <small>
              {tr(
                us
                  ? 'USD prices · CAD settlement · FX on each buy and sale'
                  : 'CAD settlement · No currency conversion',
              )}
            </small>
          </>
        )}
        <small>
          {tr('Fees paid')} · {money(b.fees)}
        </small>
      </div>
      {page === 'Analyze' && (
        <Analyze
          key={venue}
          canadian={venue === 'cad'}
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
          {totalChart}
          {holdings}
          {history}
          <FxCosts />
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
              totalChart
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
              <div className="card quote empty">
                {stock.error?.message ?? tr('Loading chart…')}
                {stock.isError && (
                  <button className="link" onClick={() => stock.refetch()}>
                    {tr('Retry quote')}
                  </button>
                )}
              </div>
            )}
            {!showTotal && <section className="card ticket">{ticket('qty')}</section>}
          </div>
          {holdings}
          {history}
          <FxCosts />
        </>
      )}
      {quick && !review && (
        <Modal title={tr(sell ? 'Sell' : 'Buy') + ' · ' + symbol} close={() => setQuick(false)}>
          <div className="cadQuick">{ticket('quickQty')}</div>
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
