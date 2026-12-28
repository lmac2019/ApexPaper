import { useText } from './i18n'
import { useState } from 'react'
import { ArrowRight, Minus, Plus } from 'lucide-react'
import { api, client } from './api'
import { usd, replayDate, type Quote, type Fill, type Side, type Feed, type ReplayOrder } from '../shared'
import { useRule, RuleReview } from './Orders'
import type { OrderCondition, MarketOrder } from '../shared'
import { Modal, Pair } from './ui'

type TicketProps = {
  feed: Feed | 'replay'
  embedded?: boolean
  initialSide?: Side
  replay?: { pause: () => void; submit: (order: ReplayOrder) => Promise<Fill> }
  quote?: Pick<Quote, 'price' | 'symbol' | 'reason' | 'time' | 'marketState'>
  stale: boolean
  cash: number
  owned: number
  averageCost?: number
  login: () => void
  authenticated: boolean
  notify: (message: string) => void
}
export function Trade({
  feed,
  embedded,
  initialSide = 'Buy',
  replay,
  quote,
  stale,
  cash,
  owned,
  averageCost = 0,
  login,
  authenticated,
  notify,
}: TicketProps) {
  const tr = useText()

  const [side, choose] = useState<Side>(initialSide),
    [input, set] = useState('1')
  const [review, show] = useState<{
    estimate: number
    requestId: string
    condition?: OrderCondition
    total: number
  } | null>(null)
  const [busy, lock] = useState(false),
    [error, fail] = useState('')
  const price = quote?.price ?? 0
  const market = feed === 'market'
  const closed = market && quote?.marketState === 'closed'
  const rule = useRule(side, price, averageCost, closed)
  const estimate = rule.target ?? price
  const max =
    side === 'Buy'
      ? estimate > 0
        ? Math.min(1000000, Math.floor(cash / estimate))
        : 0
      : Math.min(1000000, owned)
  const shares = Number(input)
  const warning = !quote
    ? tr('Waiting for quote')
    : stale
      ? tr('Refresh before trading.')
      : (!closed && tr(quote.reason)) ||
        rule.error ||
        (!shares
          ? tr('Enter whole shares.')
          : shares > max
            ? side === 'Buy'
              ? tr('Insufficient cash.')
              : tr('Not enough shares.')
            : '')
  const scheduled =
    rule.condition?.kind === 'open' ? tr('Queued order') : rule.condition ? tr('Automatic order') : null
  const sell = side === 'Sell'
  async function place() {
    if (!review || !quote || busy) return
    lock(true)
    fail('')
    try {
      if (review.condition) {
        const order = await api<MarketOrder>('orders?feed=market', {
          id: review.requestId,
          symbol: quote.symbol,
          side,
          shares,
          condition: review.condition,
        })
        await client.invalidateQueries({ queryKey: ['portfolio'] })
        notify(
          order.status === 'pending'
            ? order.kind === 'open'
              ? tr('Queued for the next market session')
              : tr('Automatic order saved for ') + order.symbol
            : tr('Order already ') + order.status,
        )
        show(null)
        set('1')
        return
      }
      const f = replay
        ? await replay.submit({ requestId: review.requestId, side, shares })
        : await api<Fill>('order?feed=' + feed, {
            requestId: review.requestId,
            estimate: review.estimate,
            side,
            shares,
            symbol: quote.symbol,
          })
      if (!replay)
        await Promise.all([
          client.invalidateQueries({ queryKey: ['portfolio'] }),
          client.invalidateQueries({ queryKey: ['quote', feed, quote.symbol] }),
        ])
      notify((sell ? tr('Sold ') : tr('Bought ')) + f.shares + ' ' + f.symbol + tr(' at ') + usd(f.price))
      show(null)
      set('1')
    } catch (err) {
      fail((err as Error).message)
      if (!replay) void client.invalidateQueries({ queryKey: ['portfolio'] })
      if (!replay) void client.invalidateQueries({ queryKey: ['quote', feed] })
    } finally {
      lock(false)
    }
  }
  return (
    <section
      className={embedded ? 'ticket' : 'card ticket'}
      onPointerDownCapture={replay?.pause}
      onFocusCapture={replay?.pause}
    >
      {!embedded && (
        <div className="spread">
          <h2>
            {tr('Trade ')}
            {quote?.symbol}
          </h2>
          <span className="dim">{replay ? tr('Replay') : (scheduled ?? tr('Market order'))}</span>
        </div>
      )}
      <div className="segment">
        {(['Buy', 'Sell'] as const).map((s) => (
          <button
            key={s}
            className={s === side ? 'active ' + s.toLowerCase() : ''}
            onClick={() => {
              if (s !== side) rule.changeSide(s)
              choose(s)
              set('1')
            }}
          >
            {tr(s)}
          </button>
        ))}
      </div>
      {market && rule.fields}
      <ShareInput input={input} set={set} owned={owned} max={max} />
      <div className="details">
        <Pair label={replay ? tr('Day close') : tr('Last price')}>{price ? usd(price) : '—'}</Pair>
        <Pair label={tr('Buying power')}>{usd(cash)}</Pair>
        <div className="spread total">
          {rule.target !== null ? tr('At trigger') : sell ? tr('Est. proceeds') : tr('Est. cost')}{' '}
          <b>{estimate > 0 && !rule.error ? usd(shares * estimate) : '—'}</b>
        </div>
      </div>
      {authenticated ? (
        <button
          className={'primary ' + side.toLowerCase()}
          disabled={!!warning}
          onClick={() => {
            replay?.pause()
            show({
              estimate: price,
              requestId: crypto.randomUUID(),
              condition: rule.condition,
              total: shares * estimate,
            })
            fail('')
          }}
        >
          {tr('Review order ')}
          <ArrowRight className="i" />
        </button>
      ) : (
        <button className="primary" onClick={login}>
          {tr('Sign in to trade ')}
          <ArrowRight className="i" />
        </button>
      )}
      <small className={'note ' + (authenticated && warning ? 'down' : '')}>
        {authenticated && warning
          ? warning
          : (rule.condition && rule.condition.kind !== 'open'
              ? tr('One-time rule · Regular trading hours')
              : '') ||
            tr(quote?.reason ?? '') ||
            (replay && quote
              ? replayDate(quote.time) + tr(' · Replay only')
              : tr('Paper trade · No real money'))}
      </small>
      {review && quote && (
        <Modal
          title={
            review.condition?.kind === 'open'
              ? tr('Review queued order')
              : review.condition
                ? tr('Review automatic order')
                : tr('Review paper trade')
          }
          busy={busy}
          close={() => show(null)}
        >
          <div className="details">
            <Pair label={tr('Order')}>
              {tr(side)} {shares} {quote.symbol}
            </Pair>
            <Pair label={review.condition ? tr('Last price') : tr('Estimated fill')}>
              {usd(review.estimate)}
            </Pair>
            <Pair
              label={
                review.condition && review.condition.kind !== 'open'
                  ? tr('Total at trigger')
                  : tr('Estimated total')
              }
            >
              {usd(review.total)}
            </Pair>
            {review.condition && !sell && (
              <Pair label={tr('Estimated buying power after reservation')}>{usd(cash - review.total)}</Pair>
            )}
            {!review.condition && (
              <Pair label={tr(market ? 'Buying power after trade' : 'Cash after trade')}>
                {usd(cash + (sell ? 1 : -1) * review.total)}
              </Pair>
            )}
          </div>
          {review.condition ? (
            <>
              <RuleReview condition={review.condition} price={review.estimate} />
              <p className="dim">
                {tr(
                  'Runs once, even when you’re offline. Cancel before it fills. If cash or shares are insufficient at execution, the order will be rejected.',
                )}
              </p>
            </>
          ) : (
            <p className="dim">
              {replay ? (
                tr('Replay only. This trade uses the historical close on ') +
                replayDate(quote.time) +
                tr('. Your other balances stay unchanged.')
              ) : (
                <>
                  {feed === 'practice'
                    ? tr('Practice account with simulated prices.')
                    : tr('Market account with last reported prices.')}{' '}
                  {tr(
                    'The server checks the latest price and rejects changes over 1%. No fees, spread or partial fills.',
                  )}
                </>
              )}
            </p>
          )}
          {error && (
            <p role="alert" className="down">
              {tr(error)}
            </p>
          )}
          <button className={'primary ' + side.toLowerCase()} disabled={busy} onClick={place}>
            {busy
              ? tr('Confirming…')
              : (review.condition?.kind === 'open'
                  ? tr('Queue ')
                  : review.condition
                    ? tr('Create automatic ')
                    : tr('Confirm paper ')) + tr(side).toLowerCase()}
          </button>
        </Modal>
      )}
    </section>
  )
}

export function ShareInput({
  id = 'qty',
  input,
  set,
  owned,
  max,
}: {
  id?: string
  input: string
  set: (value: string) => void
  owned: number
  max: number
}) {
  const tr = useText()
  const shares = Number(input)
  return (
    <div>
      <div className="spread">
        <label htmlFor={id}>{tr('Shares')}</label>
        <span className="dim">
          {owned}
          {tr(' owned')}
        </span>
      </div>
      <div className="stepper row">
        <button aria-label={tr('Subtract one share')} onClick={() => set(String(Math.max(0, shares - 1)))}>
          <Minus className="i" />
        </button>
        <input
          id={id}
          inputMode="numeric"
          value={input}
          onChange={(e) => {
            if (/^\d{0,7}$/.test(e.target.value)) set(e.target.value)
          }}
        />
        <button aria-label={tr('Add one share')} onClick={() => set(String(shares + 1))}>
          <Plus className="i" />
        </button>
      </div>
      <div className="chips">
        {[5, 10, 25].map((n) => (
          <button key={n} onClick={() => set(String(shares + n))}>
            +{n}
          </button>
        ))}
        <button onClick={() => set(String(max))}>{tr('Max')}</button>
      </div>
    </div>
  )
}
