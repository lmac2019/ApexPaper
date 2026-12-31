import { BondBoard } from './Funds'
import { useText } from './i18n'
import { useEffect, useCallback, useLayoutEffect, useState, useId } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronsUpDown, RefreshCw, Search } from 'lucide-react'
import {
  bondFunds,
  batchSize,
  type Side,
  percent,
  usd,
  buyingPower,
  type Feed,
  type RankedStock,
  type PriceHistory,
  type Portfolio,
  type MarketOrder,
} from '../shared'
import { api, quoteOptions } from './api'
import { type Paging, indexNames, MoreRows, Spark, volume, withIndexFundsFirst } from './discovery'
import { NextOpen, description, useCancelOrder } from './Orders'
import { canadianBonds } from '../cad'
import { Trade, ticketPositions } from './Trade'
import { Mark, Modal, Save } from './ui'
import './analyze.css'

type Props = {
  feed: Feed
  canadian?: boolean
  cadTrade?: (symbol: string, side: Side) => void
  paging?: Paging
  stocks: RankedStock[]
  refreshing: boolean
  failed: boolean
  refresh: () => void
  resume?: BrowsePosition
  select: (symbol: string, position: BrowsePosition) => void
  save: (symbol: string) => void
  portfolio: Portfolio
  accountStale: boolean
  authenticated: boolean
  login: () => void
  notify: (message: string) => void
}
const priceTime = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/New_York',
})
const columns = { price: 'Price', day: 'Day', week: 'Week', year: 'Year', volume: 'Volume' }
type Column = keyof typeof columns
type Sort = { column: Column; descending: boolean }
export type BrowsePosition = {
  type: (typeof types)[number]
  filter: string
  sort: Sort | null
  limit: number
  top: number
}
const periods = ['day', 'week', 'year'] as const
const types = ['All', 'Stocks', 'ETFs', 'Bonds'] as const

// Stable batches mean filtering or sorting doesn't discard already loaded history.
// Only the batches needed for visible rows (or a full return sort) are requested.
function useHistories(feed: Feed, stocks: RankedStock[], needed: RankedStock[], canadian = false) {
  const wanted = new Set(needed.map((s) => s.symbol))
  const time = stocks[0]?.time ?? 0
  const asOf = feed === 'practice' ? time : Math.floor(time / 86400000) * 86400000
  const groups: string[][] = []
  for (let i = 0; i < stocks.length; i += batchSize) {
    const group = stocks.slice(i, i + batchSize).map((s) => s.symbol)
    if (group.some((s) => wanted.has(s))) groups.push(group)
  }
  const queries = useQueries({
    queries: groups.map((group) => {
      const symbols = group.sort().join(',')
      return {
        queryKey: ['performance', canadian ? 'cad' : feed, asOf, symbols],
        queryFn: () =>
          api<PriceHistory[]>(
            (canadian ? 'cad/' : '') +
              'performance?' +
              new URLSearchParams({ feed, asOf: String(asOf), symbols }),
          ),
        staleTime: 600000,
      }
    }),
  })
  const history = new Map<string, PriceHistory>()
  const waiting = new Set<string>()
  queries.forEach((query, i) => {
    if (query.isPending) for (const symbol of groups[i]) waiting.add(symbol)
    for (const row of query.data ?? []) history.set(row.symbol, row)
  })
  const errors = queries.filter((q) => q.isError)
  return { history, waiting, errors }
}

function value(stock: RankedStock, key: Column, prices?: PriceHistory) {
  if (key === 'price' || key === 'volume') return stock[key]
  const base =
    key === 'day' ? stock.previous : key === 'year' ? (prices?.year ?? prices?.annual?.[0]) : prices?.week
  return base ? stock.price / base - 1 : null
}
function sorted(stocks: RankedStock[], sort: Sort, history?: Map<string, PriceHistory>) {
  const score = (s: RankedStock) => value(s, sort.column, history?.get(s.symbol))
  return [...stocks].sort((a, b) => {
    const x = score(a),
      y = score(b)
    if (x === y) return 0
    if (x === null) return 1
    if (y === null) return -1
    return sort.descending ? y - x : x - y
  })
}
export function QuickTicket({
  side,
  symbol,
  close,
  feed,
  portfolio,
  accountStale,
  authenticated,
  login,
  notify,
}: Pick<Props, 'feed' | 'portfolio' | 'accountStale' | 'authenticated' | 'login' | 'notify'> & {
  side: Side | 'Short' | 'Cover'
  symbol: string
  close: () => void
}) {
  const tr = useText()

  const quote = useQuery({ ...quoteOptions(feed, symbol), refetchOnMount: 'always' })
  return (
    <Modal title={tr('Trade ') + symbol} close={close}>
      {quote.isError ? (
        <div className="empty" role="alert">
          {tr(quote.error.message)}
          <button className="link" onClick={() => quote.refetch()}>
            {tr('Retry quote')}
          </button>
        </div>
      ) : !quote.data ? (
        <div className="empty">{tr('Loading quote…')}</div>
      ) : (
        <>
          <small className="ticket-time">
            {feed === 'market' ? tr('Market data') : tr('Practice · Simulated')} ·{' '}
            {priceTime.format(quote.data.time)} ET
          </small>
          <Trade
            embedded
            initialSide={side}
            feed={feed}
            quote={quote.data}
            stale={quote.isFetching || accountStale}
            cash={buyingPower(portfolio)}
            {...ticketPositions(portfolio.positions, symbol)}
            authenticated={authenticated}
            login={login}
            notify={(message) => {
              close()
              notify(message)
            }}
          />
        </>
      )}
    </Modal>
  )
}
function PendingAmount({ orders, price }: { orders: MarketOrder[]; price?: number }) {
  const tr = useText()
  let total = 0
  for (const order of orders) {
    if (order.reservedCash) total += order.reservedCash
    else {
      const unit = order.target ?? price
      if (!unit) return null
      total += unit * order.shares
    }
  }
  return (
    <span>
      {tr(orders.every((o) => o.reservedCash) ? 'Reserved cash' : 'Estimated total')} {usd(total)}
    </span>
  )
}

function PendingSummary({ orders, price }: { orders: MarketOrder[]; price?: number }) {
  const tr = useText()
  return (['Buy', 'Sell'] as const).map((side) => {
    const group = orders.filter((o) => o.side === side)
    if (!group.length) return null
    const shares = group.reduce((n, o) => n + o.shares, 0)
    return (
      <span className="pending-summary" key={side}>
        <strong>
          {tr(side)} · {tr('Shares')} {shares.toLocaleString()}
        </strong>
        <PendingAmount orders={group} price={price} />
      </span>
    )
  })
}

function CancelButton({
  symbol,
  orders,
  price,
  open,
}: {
  symbol: string
  orders: MarketOrder[]
  price?: number
  open: () => void
}) {
  const tr = useText()
  const id = useId()
  const [placement, show] = useState<'above' | 'below'>()
  function preview(button: HTMLButtonElement) {
    show(button.getBoundingClientRect().top < 165 ? 'below' : 'above')
  }
  return (
    <button
      className="browse-buy listing-cancel"
      aria-label={tr('Cancel orders for ') + symbol}
      aria-describedby={id}
      aria-haspopup="dialog"
      onMouseEnter={(e) => preview(e.currentTarget)}
      onMouseLeave={() => show(undefined)}
      onFocus={(e) => preview(e.currentTarget)}
      onBlur={() => show(undefined)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') show(undefined)
      }}
      onClick={() => {
        show(undefined)
        open()
      }}
    >
      {tr('Cancel')}
      <span id={id} role="tooltip" hidden={!placement} className="pending-preview" data-placement={placement}>
        {tr('Pending orders · ')}
        {symbol}
        <PendingSummary orders={orders} price={price} />
      </span>
    </button>
  )
}

export function Analyze(props: Props) {
  const tr = useText()

  const {
    canadian = false,
    stocks,
    feed,
    refreshing,
    failed,
    refresh,
    select,
    save,
    portfolio,
    resume,
  } = props
  const [type, setType] = useState<(typeof types)[number]>(resume?.type ?? 'All')
  const [annual, setAnnual] = useState(true)
  const [filter, setFilter] = useState(resume?.filter ?? '')
  const [sort, setSort] = useState<Sort | null>(resume?.sort ?? null)
  const [limit, setLimit] = useState(resume?.limit ?? batchSize)
  const more = useCallback(() => setLimit((n) => n + batchSize), [])
  const [ticket, setTicket] = useState<{ symbol: string; side: Side | 'Cover' }>()
  const [cancelSymbol, setCancelSymbol] = useState('')
  const pending = new Map<string, MarketOrder[]>()
  for (const order of portfolio.orders ?? []) {
    if (order.status !== 'pending') continue
    const group = pending.get(order.symbol) ?? []
    group.push(order)
    pending.set(order.symbol, group)
  }
  const canBuy = buyingPower(portfolio) > 0
  const owned = new Map(portfolio.positions.filter((p) => p.shares > 0).map((p) => [p.symbol, p.shares]))
  const borrowed = new Map(portfolio.positions.filter((p) => p.shares < 0).map((p) => [p.symbol, -p.shares]))
  const personal = [...new Set([...owned.keys(), ...borrowed.keys(), ...pending.keys()])]
  const cancelling = pending.get(cancelSymbol) ?? []
  const priceOf = (id: string) => stocks.find((stock) => stock.symbol === id)?.price
  const cancel = useCancelOrder((message) => {
    setCancelSymbol('')
    props.notify(message)
  })
  function actions(id: string) {
    const side = (owned.get(id) ?? 0) > 0 ? 'Sell' : 'Buy'
    const label = !owned.has(id) && borrowed.has(id) ? 'Cover' : side
    const orders = pending.get(id)
    return (
      <div className="listing-actions" onClick={(e) => e.stopPropagation()}>
        {(!orders || canBuy || label !== 'Buy') && (
          <button
            className={side === 'Buy' ? 'browse-buy' : 'browse-buy browse-sell'}
            aria-label={tr(label) + ' ' + id}
            onClick={() =>
              props.cadTrade ? props.cadTrade(id, side) : setTicket({ symbol: id, side: label })
            }
          >
            {tr(label)}
          </button>
        )}
        {orders && (
          <CancelButton symbol={id} orders={orders} price={priceOf(id)} open={() => setCancelSymbol(id)} />
        )}
      </div>
    )
  }
  useLayoutEffect(() => {
    if (resume && stocks.length) window.scrollTo(0, resume.top)
  }, [resume, !!stocks.length])
  const term = filter.trim().toLowerCase()
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (!canadian || !term) return
    const timer = setTimeout(() => setQuery(term), 300)
    return () => clearTimeout(timer)
  }, [canadian, term])
  const remote = useQuery({
    queryKey: ['cad-matches', term],
    enabled: canadian && term.length > 0 && query === term && term.length <= 60,
    queryFn: () => api<RankedStock[]>('cad/matches?q=' + encodeURIComponent(term)),
    staleTime: 60000,
  })
  const extras = canadian && term ? (remote.data ?? []) : []
  const found = new Set(extras.map((s) => s.symbol))
  const ranked = withIndexFundsFirst([...stocks.filter((s) => !found.has(s.symbol)), ...extras])
  const paging =
    type === 'Bonds' || (type === 'Stocks' && !props.paging?.moreStocks) ? undefined : props.paging
  const matches = ranked.filter(
    (s) =>
      (type === 'All' ||
        type === s.type + 's' ||
        (type === 'Bonds' && (canadian ? canadianBonds : bondFunds).includes(s.symbol))) &&
      (found.has(s.symbol) ||
        [s.name, s.symbol, indexNames[s.symbol]].some((text) => text?.toLowerCase().includes(term))),
  )
  const bondView = !canadian && type === 'Bonds' && feed === 'market'
  const historical = sort?.column === 'week' || sort?.column === 'year'
  const ordered = sort && !historical ? sorted(matches, sort) : matches
  const { history, waiting, errors } = useHistories(
    feed,
    ranked,
    bondView ? [] : historical ? matches : ordered.slice(0, limit),
    canadian,
  )
  const sorting = historical && waiting.size > 0
  const rows = (historical && !sorting ? sorted(matches, sort, history) : ordered).slice(0, limit)
  const newest = Math.max(...stocks.map((s) => s.time))
  function sortBy(next: Sort | null) {
    window.scrollTo(0, 0)
    setSort(next)
    setLimit(batchSize)
  }
  function column(key: Column) {
    const active = sort?.column === key
    const Icon = active ? (sort.descending ? ArrowDown : ArrowUp) : ChevronsUpDown
    return (
      <th key={key} scope="col" aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
        <button
          onClick={() => sortBy(active && !sort.descending ? null : { column: key, descending: !active })}
        >
          {tr(columns[key])} <Icon size={13} />
        </button>
      </th>
    )
  }
  return (
    <section className="card analyze" aria-label={tr('Stock and ETF performance')}>
      <div className="browse-tools">
        <div className="browse-types">
          {types.map((option) => (
            <button
              key={tr(option)}
              aria-pressed={type === option}
              onClick={() => {
                setType(option)
                setLimit(batchSize)
              }}
            >
              {tr(option)}
            </button>
          ))}
        </div>
        <label className="browse-filter row">
          <Search size={16} />
          <input
            type="search"
            placeholder={tr('Filter by symbol or name')}
            aria-label={tr('Filter listings')}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setLimit(batchSize)
            }}
          />
        </label>
        {!bondView && (
          <select
            aria-label={tr('Sort listings')}
            value={sort ? sort.column + (sort.descending ? '-' : '+') : ''}
            onChange={(e) => {
              const value = e.target.value
              sortBy(value ? { column: value.slice(0, -1) as Column, descending: value.endsWith('-') } : null)
            }}
          >
            <option value="">{tr('Most active')}</option>
            {(Object.keys(columns) as Column[]).flatMap((key) => [
              <option key={key + '-'} value={key + '-'}>
                {tr(columns[key])} ↓
              </option>,
              <option key={key + '+'} value={key + '+'}>
                {tr(columns[key])} ↑
              </option>,
            ])}
          </select>
        )}
      </div>
      {canadian && term && (
        <small role="status">
          {tr(
            remote.isError
              ? 'Canadian search unavailable. Showing loaded matches.'
              : remote.isFetching
                ? 'Searching…'
                : 'Canadian search includes listings beyond Most active.',
          )}
        </small>
      )}
      {!bondView && type === 'Bonds' && (
        <small className="fund-note">
          {tr('Bond ETFs trade by the share. Returns shown here exclude interest distributions.')}
        </small>
      )}
      {personal.length > 0 && (
        <details className="your-list">
          <summary>
            {tr('My holdings and orders (')}
            {personal.length})
          </summary>
          {personal.map((id) => (
            <div className="spread" key={id}>
              <button onClick={() => select(id, { type, filter, sort, limit, top: window.scrollY })}>
                <Mark symbol={id} />
                {id}
              </button>
              <small>
                {owned.get(id) ?? 0}
                {tr(' owned')}
                {borrowed.has(id) && ' · ' + tr('Short') + ' ' + borrowed.get(id)}
              </small>
              {actions(id)}
            </div>
          ))}
        </details>
      )}
      {bondView ? (
        <BondBoard
          filter={filter}
          stocks={stocks}
          actions={actions}
          star={(id) => <Save symbol={id} saved={portfolio.favorites.includes(id)} onSave={save} />}
          open={(id) => select(id, { type, filter, sort, limit, top: window.scrollY })}
        />
      ) : (
        <>
          <div className="browse-info spread">
            <small role="status">
              {sorting
                ? tr('Sorting returns…')
                : matches.length + (matches.length === 1 ? tr(' listing') : tr(' listings'))}
              {paging && tr(' loaded')}
              {feed === 'market' ? tr(' · May be delayed') : tr(' · Simulated prices')}
            </small>
            <button onClick={refresh} disabled={refreshing} aria-label={tr('Refresh listings')}>
              {refreshing ? tr('Updating…') : stocks.length ? priceTime.format(newest) + ' ET' : tr('Retry')}
              <RefreshCw size={14} />
            </button>
          </div>
          {failed && (
            <p className="notice" role="alert">
              {tr('Couldn’t update the listings. Try refreshing.')}
            </p>
          )}
          {!!errors.length && (
            <div role="alert" className="notice row">
              {tr('Some history is unavailable.')}
              <button className="link" onClick={() => errors.forEach((q) => q.refetch())}>
                {tr('Retry')}
              </button>
            </div>
          )}
          <div className="trend-select">
            {(['30D trend', '1Y trend'] as const).map((label, i) => (
              <button key={label} aria-pressed={annual === !!i} onClick={() => setAnnual(!!i)}>
                {tr(label)}
              </button>
            ))}
          </div>
          {rows.length ? (
            <table className="performance" aria-label={tr('Price performance')}>
              <thead>
                <tr>
                  <th scope="col">{tr('Symbol / Name')}</th>
                  {column('price')}
                  {periods.map(column)}
                  <th scope="col">{tr(annual ? '1Y trend' : '30D trend')}</th>
                  {column('volume')}
                  <th scope="col" aria-label={tr('Trade')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((stock) => {
                  const { symbol: id, price } = stock
                  const prices = history.get(id)
                  const shortHistory = !prices?.year && !!prices?.annual?.length
                  const trend = annual
                    ? prices?.year && prices.annual
                      ? [prices.year, ...prices.annual]
                      : prices?.annual
                    : prices?.month
                  const name = tr(indexNames[id] || stock.name)
                  return (
                    <tr
                      key={id}
                      onClick={() => select(id, { type, filter, sort, limit, top: window.scrollY })}
                    >
                      <td>
                        <div className="row browse-name">
                          <span onClick={(e) => e.stopPropagation()}>
                            <Save symbol={id} saved={portfolio.favorites.includes(id)} onSave={save} />
                          </span>
                          <button aria-label={tr('View ') + id + tr(' chart')} title={stock.name}>
                            <Mark symbol={id} />
                            <span>
                              <b>{id}</b>
                              {stock.type === 'ETF' && <span className="etf">ETF</span>}
                              <small>{name}</small>
                            </span>
                          </button>
                        </div>
                      </td>
                      <td>
                        {canadian ? 'C' : ''}
                        {usd(price)}
                      </td>
                      {periods.map((key) => {
                        const v = value(stock, key, prices)
                        return (
                          <td
                            key={key}
                            className={key === 'year' && shortHistory ? 'return partial-year' : 'return'}
                          >
                            <small>{tr(key === 'year' && shortHistory ? 'All' : columns[key])}</small>
                            {v === null ? (
                              <span className="dim" title={tr('History unavailable')}>
                                {waiting.has(id) ? '…' : '—'}
                              </span>
                            ) : (
                              <b className={v > 0 ? 'up' : v < 0 ? 'down' : ''}>{percent(v)}</b>
                            )}
                          </td>
                        )
                      })}
                      <td>
                        {trend?.length ? (
                          <>
                            <Spark points={[...trend, price]} up={price >= trend[0]} />
                            {annual && shortHistory && (
                              <small className="all-trend">{tr('All available')}</small>
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td title={stock.volume.toLocaleString('en-US')}>{volume.format(stock.volume)}</td>
                      <td>{actions(id)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : (
            !failed && (
              <div className="empty">
                {refreshing
                  ? tr('Loading listings…')
                  : tr('No matching listings. Try another name or use the main search.')}
              </div>
            )
          )}
          <MoreRows paging={paging} manual={!!term} count={rows.length} total={matches.length} more={more} />
          <small className="browse-note">
            {tr('All uses the first available close when less than a year of prices is available.')}{' '}
            {tr('Price changes exclude dividends. A dash means there’s no history for that period.')}
          </small>
        </>
      )}
      {ticket && <QuickTicket {...props} {...ticket} close={() => setTicket(undefined)} />}
      {cancelSymbol && (
        <Modal
          title={tr('Pending orders · ') + cancelSymbol}
          close={() => setCancelSymbol('')}
          busy={cancel.isPending}
        >
          <p className="dim">{tr('Choose an order to cancel. Filled trades cannot be cancelled.')}</p>
          {cancelling.length > 0 && <NextOpen />}
          {cancelling.length === 0 && <small>{tr('No pending orders.')}</small>}
          {cancelling.map((o) => (
            <div className="spread pending-choice" key={o.id}>
              <div>
                <b className={o.side === 'Buy' ? 'up' : 'down'}>
                  {tr(o.side)} {o.shares} {o.symbol}
                </b>
                <small>
                  {description(o, tr)} {o.bps ? ' · ' + o.bps / 100 + '%' : ''}
                </small>
                <small>{new Date(o.created).toLocaleString()}</small>
                <small>
                  <PendingAmount orders={[o]} price={priceOf(o.symbol)} />
                </small>
              </div>
              <button
                disabled={cancel.isPending}
                className="cancel-order"
                onClick={() => cancel.mutate(o.id)}
              >
                {tr('Cancel order')}
              </button>
            </div>
          ))}
        </Modal>
      )}
    </section>
  )
}
