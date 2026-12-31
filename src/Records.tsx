import { fillAction } from '../shared'
import { BatchSell } from './BatchSell'
import { positionDays } from './equity'
import { Income } from './Funds'
import { useState } from 'react'
import { QuickTicket } from './Analyze'
import type { Side, Feed, Fill } from '../shared'
import { useText } from './i18n'
import { percent, usd, type Portfolio, type Quote } from '../shared'
import { Mark, Change } from './ui'
export type Page = 'Markets' | 'Portfolio' | 'History'
export function Records({
  home = false,
  version,
  cadTrade,
  more,
  page,
  portfolio,
  select,
  prices,
  feed,
  notify,
  accountStale,
}: {
  feed: Feed | 'cad'
  cadTrade?: (id: string, side: Side) => void
  more?: () => void
  notify: (message: string) => void
  accountStale: boolean
  home?: boolean
  page: Page
  portfolio: Omit<Portfolio, 'trades'> & {
    trades: (Fill & { settled?: number; fee?: number; realized?: number | null })[]
  }
  select: (s: string, time?: number) => void
  prices: Map<string, Quote>
  version?: number
}) {
  const [ticket, setTicket] = useState<{ side: Side | 'Short' | 'Cover'; symbol: string }>()
  const tr = useText()

  const holdings = page === 'Portfolio',
    recent = page === 'Markets'
  const { positions, trades } = portfolio
  const money = (n: number) => (feed === 'cad' ? 'C' : '') + usd(n)
  const [sort, setSort] = useState({ key: 'Stock', asc: true })
  const [checked, check] = useState<string[]>([])
  const [review, show] = useState(false)
  const batch = holdings && !home
  const pending = new Set(
    portfolio.orders?.filter((o) => o.status === 'pending' && o.side === 'Sell').map((o) => o.symbol),
  )
  const eligible = positions.filter((p) => p.shares > 0 && !pending.has(p.symbol) && p.shares <= 1000000)
  const longs = new Set(positions.filter((p) => p.shares > 0).map((p) => p.symbol))
  const hedges = new Map(positions.filter((p) => p.shares < 0).map((p) => [p.symbol, p.shares]))
  const selected = eligible.filter((p) => checked.includes(p.symbol))
  const all = eligible.length > 0 && selected.length === eligible.length
  const heads = holdings
    ? ['Stock', 'Shares', 'Avg. cost', 'Price', 'Value', 'Open P&L', 'Day gain/loss', 'Trade']
    : ['Stock', 'Side', 'Shares', 'Fill price', 'Total', 'Date & time']
  const day = 86400000
  const start =
    feed === 'practice'
      ? Date.now() - day
      : Math.floor(Math.max(0, ...[...prices.values()].map((q) => q.time)) / day) * day
  const daily = positionDays(holdings ? portfolio : { trades: [] }, start)
  const rows = positions
    .map((p) => {
      const q = prices.get(p.symbol)
      const price = q?.price
      const change = daily(p.symbol, p.shares, q)
      const value = price ? Math.round(price * p.shares) : undefined
      const pnl = value === undefined ? undefined : value - Math.sign(p.shares) * p.basis
      const keys: Record<string, number | string | undefined> = {
        Stock: p.symbol,
        Shares: p.shares,
        'Avg. cost': p.basis / Math.abs(p.shares),
        Price: price || undefined,
        Value: value,
        'Day gain/loss': change?.value,
        'Open P&L': pnl,
      }
      return { p, price, change, value, pnl, key: keys[sort.key] }
    })
    .sort(({ key: a }, { key: b }) => {
      if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined)
      return (sort.asc ? 1 : -1) * (a < b ? -1 : a > b ? 1 : 0)
    })
  function actions(symbol: string, short: boolean) {
    return (
      <div className="holding-actions">
        {(['Buy', 'Sell'] as const).map((side) => (
          <button
            key={side}

            className={side === 'Buy' ? 'gain' : 'loss'}
            aria-label={tr(fillAction({ side, short })) + ' ' + symbol}
            onClick={() =>
              cadTrade ? cadTrade(symbol, side) : setTicket({ side: fillAction({ side, short }), symbol })
            }
          >
            {tr(fillAction({ side, short }))}
          </button>
        ))}
      </div>
    )
  }
  function movement(symbol: string, fill: number) {
    const price = prices.get(symbol)?.price
    if (!price)
      return (
        <span className="since-fill dim" title={tr('Unavailable')}>
          —
        </span>
      )
    const delta = price - fill
    return (
      <span
        className={'since-fill ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : 'dim')}
        title={tr('Price') + ' ' + money(price)}
      >
        {percent(delta / fill)}
      </span>
    )
  }
  function label(id: string, time?: number) {
    return (
      <button aria-label={recent ? tr('View chart') + ' ' + id : undefined} onClick={() => select(id, time)}>
        <Mark symbol={id} />
        {id}
        {recent && <span aria-hidden="true">↗</span>}
      </button>
    )
  }
  return (
    <section className="bottom card">
      <div className="spread">
        <h2>
          {home
            ? tr('Portfolio')
            : holdings
              ? tr('Holdings')
              : recent
                ? tr('Recent trades')
                : tr('All trades')}
        </h2>
        {batch && positions.length > 0 && (
          <button
            className="sell-selected"
            disabled={!selected.length || accountStale}
            onClick={() => show(true)}
          >
            {tr('Sell selected')} ({selected.length})
          </button>
        )}
        {more && (
          <button className="link" onClick={more}>
            {tr(home ? 'View portfolio' : 'History')} →
          </button>
        )}
      </div>
      {(holdings ? positions : trades).length === 0 ? (
        <div className="empty">
          {holdings ? tr('No open positions.') : tr('Your confirmed trades will appear here.')}
        </div>
      ) : (
        <div className="scroll">
          <table className={holdings ? 'holdings' : recent ? 'recent' : 'history'}>
            <thead>
              <tr>
                {heads.map((h) => (
                  <th
                    key={h}
                    aria-sort={
                      holdings && sort.key === h ? (sort.asc ? 'ascending' : 'descending') : undefined
                    }
                  >
                    {batch && h === 'Stock' && (
                      <input
                        type="checkbox"
                        aria-label={tr('Select all holdings')}
                        checked={all}
                        ref={(el) => {
                          if (el) el.indeterminate = !!selected.length && !all
                        }}
                        disabled={!eligible.length}
                        onChange={() => check(all ? [] : eligible.map((p) => p.symbol))}
                      />
                    )}
                    {holdings && h !== 'Trade' ? (
                      <button
                        aria-label={tr(h)}
                        onClick={() => setSort({ key: h, asc: sort.key === h ? !sort.asc : h === 'Stock' })}
                      >
                        {tr(h)}{' '}
                        <span aria-hidden="true">{sort.key === h ? (sort.asc ? '↑' : '↓') : '↕'}</span>
                      </button>
                    ) : (
                      tr(h)
                    )}
                    {recent && h === 'Fill price' && <span className="since-fill">{tr('Since fill')}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {holdings
                ? rows.map(({ p, price, value, change, pnl }) => {
                    const selectable = eligible.includes(p)
                    return (
                      <tr key={p.symbol + ':' + Math.sign(p.shares)}>
                        <td>
                          {batch && (
                            <input
                              type="checkbox"
                              aria-label={
                                tr('Select') +
                                ' ' +
                                (p.shares < 0 && longs.has(p.symbol) ? tr('Short') + ' ' : '') +
                                p.symbol
                              }
                              title={
                                selectable
                                  ? undefined
                                  : tr('Only long positions without pending sells can be sold in a batch.')
                              }
                              disabled={!selectable}
                              checked={selectable && checked.includes(p.symbol)}
                              onChange={(e) =>
                                check(
                                  e.target.checked
                                    ? [...checked, p.symbol]
                                    : checked.filter((s) => s !== p.symbol),
                                )
                              }
                            />
                          )}
                          {label(p.symbol)}
                        </td>
                        <td>
                          {p.shares < 0 ? tr('Short') + ' ' : hedges.has(p.symbol) && tr('Long') + ' '}
                          {Math.abs(p.shares)}
                          {p.shares > 0 && hedges.has(p.symbol) && (
                            <small className="since-fill">
                              {tr('Net shares')} {p.shares + hedges.get(p.symbol)!}
                            </small>
                          )}
                        </td>
                        <td>{money(p.basis / Math.abs(p.shares))}</td>
                        <td>{price ? money(price) : '—'}</td>
                        <td>{value !== undefined ? money(value) : '—'}</td>
                        <td>
                          {pnl !== undefined ? (
                            <Change cad={feed === 'cad'} value={pnl} base={p.basis} />
                          ) : (
                            tr('Unavailable')
                          )}
                        </td>
                        <td>
                          {change && change.base > 0 ? <Change cad={feed === 'cad'} {...change} /> : '—'}
                        </td>
                        <td>{actions(p.symbol, p.shares < 0)} </td>
                      </tr>
                    )
                  })
                : trades.slice(0, recent ? 3 : undefined).map((t) => (
                    <tr key={t.requestId} onClick={recent ? () => select(t.symbol, t.quoteTime) : undefined}>
                      <td onClick={(e) => e.stopPropagation()}>{label(t.symbol, t.quoteTime)}</td>
                      <td>
                        <span className={'tag ' + (t.side === 'Buy' ? 'gain' : 'loss')}>
                          {tr(fillAction(t))}
                        </span>
                      </td>
                      <td>{t.shares}</td>
                      <td>
                        {feed === 'cad' && !t.symbol.includes('.') ? 'US' + usd(t.price) : money(t.price)}
                        {recent &&
                          movement(
                            t.symbol,
                            t.settled !== undefined
                              ? (t.settled - (t.side === 'Buy' ? 1 : -1) * (t.fee ?? 0)) / t.shares
                              : t.price,
                          )}
                      </td>
                      <td>
                        {money(t.settled ?? t.shares * t.price)}
                        {!!t.fee && (
                          <small className="since-fill">
                            {tr('FX cost')} {money(t.fee)}
                          </small>
                        )}
                        {!recent && t.realized != null && (
                          <div className={t.realized >= 0 ? 'up' : 'down'}>
                            {tr('Realized P&L')} {money(t.realized)}
                          </div>
                        )}
                      </td>
                      <td>{new Date(t.created).toLocaleString()}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      {batch && eligible.length < positions.length && (
        <small>{tr('Only long positions without pending sells can be sold in a batch.')}</small>
      )}
      {review && (
        <BatchSell
          feed={feed}
          positions={selected}
          version={version}
          close={(submitted) => {
            show(false)
            if (submitted) check([])
          }}
        />
      )}
      {holdings && !home && feed === 'market' && <Income portfolio={portfolio} notify={notify} />}
      {feed !== 'cad' && (holdings || recent) && ticket && (
        <QuickTicket
          {...ticket}
          authenticated
          login={() => {}}
          portfolio={portfolio}
          feed={feed}
          notify={notify}
          accountStale={accountStale}
          close={() => setTicket(undefined)}
        />
      )}
    </section>
  )
}
