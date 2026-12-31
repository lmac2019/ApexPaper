import { fillAction } from '../shared'
import { useState } from 'react'
import { useText } from './i18n'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, RefreshCw, Trophy } from 'lucide-react'
import { percent, usd, type Ranking, type HistoryPage, type PublicRule } from '../shared'
import { api } from './api'
import { Mark } from './ui'

function HistoryToggle({ id }: { id?: string }) {
  const tr = useText()
  const [show, setShow] = useState(false)
  return (
    <div className="shared-history">
      {id ? (
        <>
          <button className="link" aria-expanded={show} onClick={() => setShow(!show)}>
            {tr(show ? 'Hide trade history' : 'View trade history')}
            <ChevronDown size={15} />
          </button>
          {show && <PublicHistory id={id} />}
        </>
      ) : (
        <small>{tr('Trade history is private.')}</small>
      )}
    </div>
  )
}
function PublicHistory({ id }: { id: string }) {
  const tr = useText()
  const [page, setPage] = useState(0)
  const history = useQuery({
    queryKey: ['rankings', 'history', id, page],
    queryFn: () => api<HistoryPage>('rankings/' + id + '/trades?page=' + page),
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 60000,
  })
  if (history.isError)
    return (
      <button className="link" onClick={() => history.refetch()}>
        {tr('Retry')}
      </button>
    )
  if (!history.data) return <small>{tr('Loading…')}</small>
  return (
    <>
      {history.data.trades.length === 0 && <small>{tr('No Market trades yet.')}</small>}
      {history.data.trades.map((fill, i) => (
        <div className="shared-fill" key={i}>
          <b className={fill.side === 'Buy' ? 'up' : 'down'}>{tr(fillAction(fill))}</b>
          <strong>{fill.symbol}</strong>
          <span>{usd(fill.price)}</span>
          <time dateTime={new Date(fill.created).toISOString()}>
            {new Date(fill.created).toLocaleString()}
          </time>
          {fill.realized != null && fill.realizedReturn != null && (
            <div className="sell-result">
              {tr('Realized P&L')}{' '}
              <b className={fill.realized > 0 ? 'up' : fill.realized < 0 ? 'down' : ''}>
                {fill.realized > 0 ? '+' : ''}
                {usd(fill.realized)} ({percent(fill.realizedReturn)})
              </b>
            </div>
          )}
        </div>
      ))}
      <div className="spread">
        {page > 0 && (
          <button className="link" onClick={() => setPage(page - 1)}>
            {tr('Newer trades')}
          </button>
        )}
        {history.data.more && (
          <button className="link" onClick={() => setPage(page + 1)}>
            {tr('Older trades')}
          </button>
        )}
      </div>
    </>
  )
}
function Rule({ rule }: { rule: PublicRule }) {
  const tr = useText()

  return (
    <div className="public-rule">
      <strong className={rule.side === 'Buy' ? 'up' : 'down'}>{tr(rule.side)}</strong>
      <b>{rule.symbol}</b>
      <span>
        {rule.kind === 'open'
          ? tr('Next market open')
          : rule.kind === 'price'
            ? (rule.direction === 'above' ? '≥ ' : '≤ ') + usd(rule.target)
            : (rule.direction === 'above' ? '+' : '−') +
              rule.bps / 100 +
              '% · ' +
              (rule.reference === 'cost' ? tr('Average cost') : tr('Last price'))}
      </span>
    </div>
  )
}
export function Rankings({ settings, published }: { settings: () => void; published: boolean }) {
  const tr = useText()

  const board = useQuery({
    queryKey: ['rankings'],
    queryFn: () => api<Ranking[]>('rankings'),
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 60000,
  })
  return (
    <div className="rankings">
      <div className="intro spread">
        <div className="row">
          <Trophy size={23} />
          <h1>{tr('Rankings')}</h1>
        </div>
        <button className="link" onClick={settings}>
          {published ? tr('Manage visibility') : tr('Join rankings')}
        </button>
      </div>
      <section className="card">
        <div className="spread rank-heading">
          <div>
            <h2>{tr('Market performance')}</h2>
            <small>
              {tr('Net worth includes Market cash and the current value of holdings. Prices may be delayed.')}
            </small>
          </div>
          <button
            className="close"
            aria-label={tr('Refresh rankings')}
            disabled={board.isFetching}
            onClick={() => board.refetch()}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        {board.isError ? (
          <p role="alert" className="empty">
            {tr('Rankings unavailable. Try refreshing.')}
          </p>
        ) : !board.data ? (
          <p className="empty">{tr('Loading…')}</p>
        ) : !board.data.length ? (
          <div className="empty rank-empty">
            <Trophy size={34} />
            <h2>{tr('No public profiles yet')}</h2>
            <p>{tr('Join from your profile to share your net worth, holdings and active rules.')}</p>
          </div>
        ) : (
          board.data.map((row, i) => (
            <article key={row.historyKey ?? i + '-' + row.name}>
              <details className="rank-entry">
                <summary>
                  <span className="place">{row.rank ?? '—'}</span>
                  <bdi>{row.name}</bdi>
                  <span className="net-worth">
                    <small>{tr('Net worth')}</small>
                    {row.netWorth == null ? '—' : usd(row.netWorth)}
                  </span>
                  <ChevronDown size={18} />
                </summary>
                <div className="rank-info">
                  <div>
                    <h3>{tr('Holdings')}</h3>
                    <div className="rank-symbols">
                      {row.symbols.length ? (
                        row.symbols.map((id) => (
                          <span className="row" key={id}>
                            <Mark symbol={id} />
                            {row.hedged?.includes(id)
                              ? tr('Long + Short') + ' '
                              : row.shorts?.includes(id) && tr('Short') + ' '}
                            {id}
                          </span>
                        ))
                      ) : (
                        <small>{tr('No open positions.')}</small>
                      )}
                    </div>
                  </div>
                  <div>
                    <h3>{tr('Active orders')}</h3>
                    {row.rules.length ? (
                      row.rules.map((rule, k) => <Rule key={k} rule={rule} />)
                    ) : (
                      <small>{tr('No pending orders.')}</small>
                    )}
                  </div>
                </div>
              </details>
              <HistoryToggle id={row.historyKey} />
            </article>
          ))
        )}
      </section>
      <small>{tr('Only public Market profiles appear here. Missing quotes leave a profile unranked.')}</small>
    </div>
  )
}
