import { useText } from './i18n'
import { Fragment, useCallback, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { batchSize, percent, usd, type RankedStock, type Summary } from '../shared'
import { Mark, Save } from './ui'
import { type Paging, indexNames, MoreRows, Spark, volume, withIndexFundsFirst } from './discovery'

type Props = {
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
export function List({ paging, stocks, symbol, favorites, prices, select, save, analyze, status }: Props) {
  const tr = useText()

  const [watch, set] = useState(false)
  const [limit, setLimit] = useState(batchSize)
  const more = useCallback(() => setLimit((n) => n + batchSize), [])
  const rows = watch
    ? favorites.map((id) => ({ id, stock: prices.get(id) ?? stocks.find((t) => t.symbol === id) }))
    : withIndexFundsFirst(stocks)
        .slice(0, limit)
        .map((s) => {
          const price = prices.get(s.symbol)
          return { id: s.symbol, stock: price ? { ...price, volume: s.volume } : s }
        })
  const pins = watch ? 0 : rows.filter(({ id }) => indexNames[id]).length
  return (
    <section className="card list" id="list">
      <div className="tabs">
        {['Most active', 'Watchlist'].map((label, i) => (
          <button className={watch === !!i ? 'active' : ''} onClick={() => set(!!i)} key={tr(label)}>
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
      <div className="spread caption">
        <span>{watch ? tr('Saved stocks') : pins ? tr('Index ETFs') : tr('By share volume')}</span>
        <span>{tr('Price / Day')}</span>
      </div>
      <div className="rows" key={watch ? 'saved' : 'active'}>
        {!watch && status && <div className="empty">{status}</div>}
        {watch && !favorites.length && <div className="empty">{tr('Star a stock to follow it here.')}</div>}
        {rows.map(({ id, stock: s }, i) => (
          <Fragment key={id}>
            {pins > 0 && i === pins && <div className="caption volume-label">{tr('By share volume')}</div>}
            <div className={'listItem ' + (symbol === id ? 'chosen' : '')}>
              <Save symbol={id} saved={favorites.includes(id)} onSave={save} />
              <button onClick={() => select(id)} title={s?.name}>
                <span className="identity row">
                  <Mark symbol={id} />
                  <span>
                    <b>{id}</b>
                    <small>{i < pins ? tr(indexNames[id]) : s ? volume.format(s.volume) : '—'}</small>
                  </span>
                </span>
                {i >= pins && s?.trend && s.trend.length > 1 && (
                  <Spark points={s.trend} up={s.price >= s.previous} />
                )}
                <span className="right">
                  <b>{s ? usd(s.price) : '—'}</b>
                  {s && (
                    <small className={s.price >= s.previous ? 'up' : 'down'}>
                      {percent(s.price / s.previous - 1)}
                    </small>
                  )}
                </span>
              </button>
            </div>
          </Fragment>
        ))}
        {!watch && <MoreRows paging={paging} count={rows.length} total={stocks.length} more={more} />}
      </div>
    </section>
  )
}
