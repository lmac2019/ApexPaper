import { Income } from './Funds'
import { useState } from 'react'
import { QuickTicket } from './Analyze'
import type { Side, Feed } from '../shared'
import { useText } from './i18n'
import { percent, usd, type Portfolio, type Summary } from '../shared'
import { Mark, Change } from './ui'
export type Page = 'Markets' | 'Portfolio' | 'History'
export function Records({
  home = false,
  page,
  portfolio,
  select,
  prices,
  feed,
  notify,
  accountStale,
}: {
  feed: Feed
  notify: (message: string) => void
  accountStale: boolean
  home?: boolean
  page: Page
  portfolio: Portfolio
  select: (s: string, time?: number) => void
  prices: Map<string, Summary>
}) {
  const [ticket, setTicket] = useState<{ side: Side; symbol: string }>()
  const tr = useText()

  const holdings = page === 'Portfolio',
    recent = page === 'Markets'
  const { positions, trades } = portfolio
  const heads = holdings
    ? ['Stock', 'Shares', 'Avg. cost', 'Price', 'Value', 'Open P&L', 'Trade']
    : ['Stock', 'Side', 'Shares', 'Fill price', 'Total', 'Date & time']
  function actions(symbol: string) {
    return (
      <div className="holding-actions">
        {(['Buy', 'Sell'] as const).map((side) => (
          <button
            key={side}
            disabled={side === 'Sell' && !positions.some((p) => p.symbol === symbol && p.shares > 0)}
            className={side === 'Buy' ? 'gain' : 'loss'}
            aria-label={tr(side) + ' ' + symbol}
            onClick={() => setTicket({ side, symbol })}
          >
            {tr(side)}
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
        title={tr('Price') + ' ' + usd(price)}
      >
        {percent(delta / fill)}
      </span>
    )
  }
  function label(id: string, time?: number) {
    return (
      <button onClick={() => select(id, time)}>
        <Mark symbol={id} />
        {id}
      </button>
    )
  }
  return (
    <section className="bottom card">
      <div className="spread">
        <h2>{holdings ? tr('Holdings') : recent ? tr('Recent trades') : tr('All trades')}</h2>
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
                  <th key={h}>
                    {tr(h)}
                    {recent && h === 'Fill price' && <span className="since-fill">{tr('Since fill')}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {holdings
                ? positions.map((p) => {
                    const price = prices.get(p.symbol)?.price
                    return (
                      <tr key={p.symbol}>
                        <td>{label(p.symbol)}</td>
                        <td>{p.shares}</td>
                        <td>{usd(p.basis / p.shares)}</td>
                        <td>{price ? usd(price) : '—'}</td>
                        <td>{price ? usd(p.shares * price) : '—'}</td>
                        <td>
                          {price ? (
                            <Change value={price * p.shares - p.basis} base={p.basis} />
                          ) : (
                            tr('Unavailable')
                          )}
                        </td>
                        <td>{actions(p.symbol)} </td>
                      </tr>
                    )
                  })
                : trades.slice(0, recent ? 3 : undefined).map((t) => (
                    <tr key={t.requestId} onClick={recent ? () => select(t.symbol, t.quoteTime) : undefined}>
                      <td onClick={(e) => e.stopPropagation()}>{label(t.symbol, t.quoteTime)}</td>
                      <td>
                        <span className={'tag ' + (t.side === 'Buy' ? 'gain' : 'loss')}>{tr(t.side)}</span>
                      </td>
                      <td>{t.shares}</td>
                      <td>
                        {usd(t.price)}
                        {recent && movement(t.symbol, t.price)}
                      </td>
                      <td>{usd(t.shares * t.price)}</td>
                      <td>{new Date(t.created).toLocaleString()}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      {holdings && !home && feed === 'market' && <Income portfolio={portfolio} notify={notify} />}
      {(holdings || recent) && ticket && (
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
