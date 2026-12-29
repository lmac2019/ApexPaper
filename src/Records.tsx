import { fillAction } from '../shared'
import { Income } from './Funds'
import { useState } from 'react'
import { QuickTicket } from './Analyze'
import type { Side, Feed, Fill } from '../shared'
import { useText } from './i18n'
import { percent, usd, type Portfolio, type Summary } from '../shared'
import { Mark, Change } from './ui'
export type Page = 'Markets' | 'Portfolio' | 'History'
export function Records({
  home = false,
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
  prices: Map<string, Summary>
}) {
  const [ticket, setTicket] = useState<{ side: Side; symbol: string }>()
  const tr = useText()

  const holdings = page === 'Portfolio',
    recent = page === 'Markets'
  const { positions, trades } = portfolio
  const money = (n: number) => (feed === 'cad' ? 'C' : '') + usd(n)
  const heads = holdings
    ? ['Stock', 'Shares', 'Avg. cost', 'Price', 'Value', 'Open P&L', 'Trade']
    : ['Stock', 'Side', 'Shares', 'Fill price', 'Total', 'Date & time']
  function actions(symbol: string, short: boolean) {
    return (
      <div className="holding-actions">
        {(['Buy', 'Sell'] as const).map((side) => (
          <button
            key={side}

            className={side === 'Buy' ? 'gain' : 'loss'}
            aria-label={tr(fillAction({ side, short })) + ' ' + symbol}
            onClick={() => (cadTrade ? cadTrade(symbol, side) : setTicket({ side, symbol }))}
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
                        <td>
                          {p.shares < 0 && tr('Short') + ' '}
                          {Math.abs(p.shares)}
                        </td>
                        <td>{money(p.basis / Math.abs(p.shares))}</td>
                        <td>{price ? money(price) : '—'}</td>
                        <td>{price ? money(p.shares * price) : '—'}</td>
                        <td>
                          {price ? (
                            <Change
                              cad={feed === 'cad'}
                              value={Math.round(price * p.shares) - Math.sign(p.shares) * p.basis}
                              base={p.basis}
                            />
                          ) : (
                            tr('Unavailable')
                          )}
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
