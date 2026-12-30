import { useState } from 'react'
import { settleUsd, usListing, type CadBook } from '../cad'
import { usd, type Feed, type Position, type Quote } from '../shared'
import { api, client, quoteOptions } from './api'
import { useText } from './i18n'
import { Modal } from './ui'

type Sale = Position & {
  requestId: string
  quote?: Quote
  queued: boolean
  total: number
  fee: number
  error?: string
}

export function BatchSell({
  feed,
  positions,
  version,
  close,
}: {
  feed: Feed | 'cad'
  positions: Position[]
  version?: number
  close: (submitted: boolean) => void
}) {
  const tr = useText()
  const cad = feed === 'cad'
  const money = (value: number) => (cad ? 'C' : '') + usd(value)
  const [sales, setSales] = useState<Sale[]>([])
  const [busy, lock] = useState(false)
  const [results, report] = useState<string[]>([])
  const [selection] = useState(positions)
  const [reviewVersion] = useState(version)
  const changed =
    version !== reviewVersion ||
    positions.length !== selection.length ||
    selection.some(
      (p) => !positions.some((current) => current.symbol === p.symbol && current.shares === p.shares),
    )
  async function review() {
    lock(true)
    const rows = await Promise.all(
      selection.map(async (p): Promise<Sale> => {
        const row = { ...p, requestId: crypto.randomUUID(), queued: false, total: 0, fee: 0 }
        try {
          const q = await client.fetchQuery({ ...quoteOptions(feed, p.symbol), staleTime: 0 })
          const queued = feed === 'market' && q.marketState === 'closed'
          if (q.symbol !== p.symbol || !q.price || (!queued && !q.eligible))
            return { ...row, error: q.reason || 'Unavailable' }
          const amount = q.price * p.shares
          if (cad && usListing(p.symbol)) {
            if (!q.fx) return { ...row, error: 'Unavailable' }
            return { ...row, quote: q, ...settleUsd(amount, q.fx.rate, true) }
          }
          return { ...row, quote: q, queued, total: amount }
        } catch (e) {
          return { ...row, error: (e as Error).message }
        }
      }),
    )
    setSales(rows)
    lock(false)
  }
  async function submit() {
    if (busy || changed || results.length) return
    lock(true)
    const outcomes: string[] = []
    let currentVersion = reviewVersion
    for (const [index, row] of sales.entries()) {
      const { symbol, shares, requestId, queued, quote: q } = row
      if (!q) continue
      try {
        if (cad) {
          if (index > 0) {
            const { account } = await api<{ account: CadBook }>('cad/ledger')
            if (account.history[0]?.requestId !== sales[index - 1].requestId)
              throw new Error('Account changed. Refresh and review.')
            currentVersion = account.version
          }
          await api('cad/trade', {
            symbol,
            quantity: -shares,
            requestId,
            price: q.price,
            rate: q.fx?.rate,
            version: currentVersion,
          })
        } else if (queued) {
          await api('orders?feed=market', {
            id: requestId,
            symbol,
            shares,
            side: 'Sell',
            condition: { kind: 'open' },
          })
        } else {
          await api('order?feed=' + feed, { requestId, symbol, shares, estimate: q.price, side: 'Sell' })
        }
        outcomes.push(symbol + ' · ' + tr(queued ? 'Queued order' : 'Paper trade filled.'))
      } catch (e) {
        outcomes.push(symbol + ' · ' + tr((e as Error).message))
        if (cad) {
          for (const rest of sales.slice(index + 1)) outcomes.push(rest.symbol + ' · ' + tr('Not submitted'))
          break
        }
      }
      report([...outcomes])
    }
    report(outcomes)
    await client.invalidateQueries({ queryKey: [cad ? 'cad' : 'portfolio'] })
    lock(false)
  }
  const blocked = sales.some((s) => s.error)
  return (
    <Modal title={tr('Sell selected')} busy={busy} close={() => close(!!results.length)}>
      {results.length ? (
        <>
          <div role="status">
            {results.map((r) => (
              <p key={r}>{r}</p>
            ))}
          </div>
          <button className="primary" disabled={busy} onClick={() => close(true)}>
            {tr('Done')}
          </button>
        </>
      ) : (
        <>
          <p>
            {tr(
              'Sell all shares of each selected holding. Orders are processed separately and may fill independently.',
            )}
          </p>
          {selection.map(({ symbol, shares }, i) => {
            const row = sales[i]
            return (
              <div className="sale-line" key={symbol}>
                <b>
                  {symbol} × {shares}
                </b>
                {row && (
                  <span>
                    {row.error ? (
                      tr(row.error)
                    ) : (
                      <>
                        {row.queued && tr('Queued order') + ' · '}
                        {money(row.total)}
                        {row.fee > 0 && (
                          <small>
                            {tr('FX cost')} {money(row.fee)}
                          </small>
                        )}
                      </>
                    )}
                  </span>
                )}
              </div>
            )
          })}
          {sales.some((s) => s.queued) && <p>{tr('Queued for the next market session')}</p>}
          {!!sales.length && !blocked && (
            <p>
              {tr('Est. proceeds')} · {money(sales.reduce((sum, s) => sum + s.total, 0))}
            </p>
          )}
          {changed && <p role="alert">{tr('Account changed. Refresh and review.')}</p>}
          <button
            disabled={busy || changed}
            className="primary destructive"
            onClick={sales.length && !blocked ? submit : review}
          >
            {tr(
              busy
                ? 'Please wait…'
                : blocked
                  ? 'Retry quote'
                  : sales.length
                    ? 'Confirm sales'
                    : 'Review sales',
            )}
          </button>
        </>
      )}
    </Modal>
  )
}
