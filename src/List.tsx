import { useText } from './i18n'
import { useCallback, useState } from 'react'
import { ArrowUpRight, Wallet } from 'lucide-react'
import { batchSize, percent, usd, type RankedStock, type Summary } from '../shared'
import { Mark, Save } from './ui'
import { type Paging, MoreRows, Spark, volume } from './discovery'
import { useSeries } from './series'
import { type Account } from './marketCalendar'

type Props = {
  account: Account
  owner?: string
  auto: boolean
  total: number | null
  onTotal: () => void
  paging?: Paging
  stocks: RankedStock[]
  symbol: string
  favorites: string[]
  prices: Map<string, Summary>
  select: (s: string) => void
  save: (s: string) => void
  analyze: () => void
  status: string
}
const sorts = ['Volume', 'Top gainers', 'Top losers', 'Highest price', 'Lowest price', 'Symbol A–Z']
function preference(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
}
export function List({
  account,
  owner,
  auto,
  total,
  onTotal,
  paging,
  stocks,
  symbol,
  favorites,
  prices,
  select,
  save,
  analyze,
  status,
}: Props) {
  const tr = useText()
  const key = 'apex-list-' + (owner ?? 'guest') + '-' + account
  const [watch, set] = useState(() => preference(key) === 'watch')
  const [sort, sortBy] = useState(() => sorts.find((s) => s === preference(key + '-sort')) ?? 'Volume')
  const [limit, setLimit] = useState(batchSize)
  const more = useCallback(() => setLimit((n) => n + batchSize), [])
  const items = watch
    ? favorites.map((id) => ({ id, stock: prices.get(id) ?? stocks.find((s) => s.symbol === id) }))
    : stocks.map((stock) => ({ id: stock.symbol, stock }))
  items.sort((a, b) => {
    if (sort === 'Symbol A–Z') return a.id.localeCompare(b.id)
    if (!a.stock || !b.stock) return Number(!!b.stock) - Number(!!a.stock)
    if (sort === 'Top gainers' || sort === 'Top losers')
      return (
        (sort === 'Top gainers' ? 1 : -1) *
        (b.stock.price / b.stock.previous - a.stock.price / a.stock.previous)
      )
    if (sort === 'Lowest price') return a.stock.price - b.stock.price
    return sort === 'Highest price' ? b.stock.price - a.stock.price : b.stock.volume - a.stock.volume
  })
  const rows = items.slice(0, limit)
  const series = useSeries(
    account,
    '1D',
    rows.filter((r) => account !== 'practice' || !r.stock?.trend).map((r) => r.id),
    'trend',
    auto,
  )
  const currency = (n: number, id?: string) =>
    (account === 'cad' ? (id && !id.includes('.') ? 'US' : 'C') : '') + usd(n)
  return (
    <section className="card list" id="list">
      <div className="tabs">
        {['Most active', 'Watchlist'].map((label, i) => (
          <button
            className={watch === !!i ? 'active' : ''}
            onClick={() => {
              set(!!i)
              store(key, i ? 'watch' : 'active')
              setLimit(batchSize)
            }}
            key={label}
          >
            {tr(label)}
          </button>
        ))}
        <button
          className="expand-list"
          aria-label={tr('Open Analyze')}
          title={tr('Open Analyze')}
          onClick={analyze}
        >
          <ArrowUpRight className="i" />
        </button>
      </div>
      {
        <button
          aria-label={tr('Total')}
          className="totalRow"
          aria-pressed={symbol === 'Total'}
          onClick={onTotal}
        >
          <Wallet size={17} />
          {tr('Total')}
          <b>{owner && total !== null ? currency(total) : tr('Portfolio value')}</b>
        </button>
      }
      <div className="spread caption">
        <select
          aria-label={tr('Sort by')}
          value={sort}
          onChange={(e) => {
            sortBy(e.target.value)
            store(key + '-sort', e.target.value)
            setLimit(batchSize)
          }}
        >
          {sorts.map((s) => (
            <option key={s} value={s}>
              {tr(s)}
            </option>
          ))}
        </select>
        <span>{tr('Day trend')}</span>
        <span>{tr('Price / Day')}</span>
      </div>
      <div className="rows" key={String(watch) + sort}>
        {!watch && status && <div className="empty">{status}</div>}
        {watch && !favorites.length && <div className="empty">{tr('Star a stock to follow it here.')}</div>}
        {rows.map(({ id, stock: s }) => {
          const points = series.data[id]?.map((p) => p.price) ?? s?.trend
          return (
            <div key={id} className={'listItem ' + (symbol === id ? 'chosen' : '')}>
              <Save symbol={id} saved={favorites.includes(id)} onSave={save} />
              <button onClick={() => select(id)} title={s?.name}>
                <span className="identity row">
                  <Mark symbol={id} />
                  <span>
                    <b>{id}</b>
                    <small>{s ? volume.format(s.volume) : '—'}</small>
                  </span>
                </span>
                {points && points.length > 1 ? (
                  <Spark points={points} up={s ? s.price >= s.previous : points.at(-1)! >= points[0]} />
                ) : (
                  <span className="dim">—</span>
                )}
                <span className="right">
                  <b>{s ? currency(s.price, id) : '—'}</b>
                  {s && (
                    <small className={s.price >= s.previous ? 'up' : 'down'}>
                      {percent(s.price / s.previous - 1)}
                    </small>
                  )}
                </span>
              </button>
            </div>
          )
        })}
        <MoreRows paging={watch ? undefined : paging} count={rows.length} total={items.length} more={more} />
      </div>
    </section>
  )
}
