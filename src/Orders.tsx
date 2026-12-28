import { useText, type Translate } from './i18n'
import { useContext, useEffect, useState } from 'react'
import { LanguageContext } from './i18n'
import { exchangeZone, nextMarketOpen } from './marketCalendar'
import { useMutation } from '@tanstack/react-query'
import { Clock3 } from 'lucide-react'
import { api, client } from './api'
import { Mark, Pair } from './ui'
import {
  triggerPrice,
  usd,
  type Reference,
  type Direction,
  type MarketOrder,
  type OrderCondition,
  type Side,
} from '../shared'
import './orders.css'

export function NextOpen() {
  const tr = useText()
  const language = useContext(LanguageContext)
  const [open, setOpen] = useState(() => nextMarketOpen(Date.now()))
  useEffect(() => {
    const update = () => setOpen(nextMarketOpen(Date.now()))
    const timer = window.setTimeout(update, Math.max(0, open - Date.now()) + 100)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [open])
  const date = new Date(open)
  return (
    <div className="next-open">
      <span>{tr('Next scheduled open')}</span>
      <time dateTime={date.toISOString()}>
        {date.toLocaleDateString(language, {
          timeZone: exchangeZone,
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })}{' '}
        · {tr('9:30 AM ET')}
      </time>
    </div>
  )
}

type Draft = {
  kind: 'market' | 'price' | 'percent'
  direction: Direction
  value: string
  reference: Reference
}
function amount(value: string) {
  return /^(?:\d{1,7}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) ? Math.round(Number(value) * 100) : 0
}
const source = (reference: Reference) => (reference === 'cost' ? 'Average cost' : 'Last price')
const boundary = (direction: Direction, target: number, tr: Translate) =>
  tr(direction === 'above' ? 'At or above' : 'At or below') + ' ' + usd(target)
const relative = (direction: Direction, bps: number) => (direction === 'above' ? '+' : '−') + bps / 100 + '%'

export function useRule(side: Side, last: number, cost: number, closed: boolean) {
  const tr = useText()

  const [draft, setDraft] = useState<Draft>({
    kind: 'market',
    direction: side === 'Sell' ? 'above' : 'below',
    value: '',
    reference: 'last',
  })
  const { kind, direction, value, reference } = draft
  const base = reference === 'cost' ? cost : last
  const units = amount(value)
  const condition: OrderCondition | undefined =
    kind === 'market'
      ? closed
        ? { kind: 'open' }
        : undefined
      : kind === 'price'
        ? { kind, direction, target: units }
        : { kind, direction, bps: units, reference, base }
  const target = condition ? triggerPrice(condition) : null
  const error =
    kind === 'percent' && !units
      ? tr('Enter a positive percentage with up to two decimals.')
      : kind === 'percent' && !base
        ? tr('Choose an available reference price.')
        : kind === 'percent' && (units > 1000000 || (direction === 'below' && units >= 10000))
          ? tr('Choose a smaller percentage.')
          : target !== null && (target < 1 || target > 100000000)
            ? kind === 'price'
              ? tr('Enter a valid price in dollars.')
              : tr('Enter a valid percentage.')
            : ''

  function reset(s: Side, next: Draft['kind']) {
    setDraft({
      kind: next,
      direction: s === 'Buy' ? 'below' : 'above',
      value: '',
      reference: s === 'Sell' && cost ? 'cost' : 'last',
    })
  }
  const fields = (
    <div className="order-fields">
      <label className="order-mode">
        {tr('Order type')}
        <select value={kind} onChange={(e) => reset(side, e.target.value as Draft['kind'])}>
          <option value="market">{closed ? tr('Next market open') : tr('Market order')}</option>
          <option value="price">{tr('Target price')}</option>
          <option value="percent">{tr('Percentage change')}</option>
        </select>
      </label>
      {closed && <NextOpen />}
      {kind !== 'market' && (
        <>
          {kind === 'percent' && (
            <label className="order-mode">
              {tr('Reference')}
              <select
                value={reference}
                onChange={(e) => setDraft({ ...draft, reference: e.target.value as Reference })}
              >
                <option value="last">
                  {tr('Last · ')}
                  {usd(last)}
                </option>
                <option value="cost" disabled={!cost}>
                  {cost ? tr('Avg. cost · ') + usd(cost) : tr('No shares owned')}
                </option>
              </select>
            </label>
          )}
          <div className="order-condition">
            <select
              aria-label={tr('Trigger direction')}
              value={direction}
              onChange={(e) => setDraft({ ...draft, direction: e.target.value as Direction })}
            >
              <option value="above">{kind === 'price' ? tr('At or above') : tr('Rises by')}</option>
              <option value="below">{kind === 'price' ? tr('At or below') : tr('Drops by')}</option>
            </select>
            <label>
              {kind === 'price' && '$'}
              <input
                aria-label={kind === 'price' ? tr('Target price in dollars') : tr('Percentage change')}
                value={value}
                type="text"
                inputMode="decimal"
                maxLength={10}
                placeholder={kind === 'price' ? '150.00' : '5'}
                onChange={(e) => setDraft({ ...draft, value: e.target.value })}
              />
              {kind === 'percent' && '%'}
            </label>
          </div>
          {!error && target !== null && (
            <small className="trigger-preview">
              {tr(side)} {boundary(direction, target, tr).toLowerCase()}
            </small>
          )}
        </>
      )}
    </div>
  )
  return { condition, target, error, fields, changeSide: (next: Side) => reset(next, kind) }
}

export function RuleReview({ condition, price }: { condition: OrderCondition; price: number }) {
  const tr = useText()

  const target = triggerPrice(condition)
  if (condition.kind === 'open' || target === null)
    return (
      <>
        <div className="details">
          <Pair label={tr('When')}>{tr('Next regular session')}</Pair>
        </div>
        <NextOpen />
        <p className="dim">
          {tr(
            'The first fresh price we see during regular trading hours will be your paper fill. It can differ from the last close.',
          )}
        </p>
      </>
    )
  const already = condition.direction === 'above' ? price >= target : price <= target
  return (
    <>
      <div className="details">
        {condition.kind === 'percent' && (
          <Pair label={tr(source(condition.reference))}>
            {usd(condition.base)} ({relative(condition.direction, condition.bps)})
          </Pair>
        )}
        <Pair label={tr('Trigger')}>{boundary(condition.direction, target, tr)}</Pair>
      </div>
      {already && (
        <p role="status">
          {tr('The last price already meets this condition. This order may fill at the next check.')}
        </p>
      )}
      <p className="dim">
        {tr(
          'Checked about once a minute during regular trading hours. A brief move between checks can be missed. The trade uses the observed price, which may differ from the trigger.',
        )}
      </p>
    </>
  )
}

export function description(order: MarketOrder, tr: Translate) {
  if (order.kind === 'open') return tr('Next market open')
  return boundary(order.direction!, order.target!, tr)
}
function when(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
function result(order: MarketOrder, tr: Translate) {
  if (order.status === 'cancelled') return 'Cancelled'
  if (order.status === 'filled') return tr('Filled at ') + usd(order.observedPrice!)
  if (order.status === 'rejected')
    return order.side === 'Buy' ? 'Rejected · Insufficient cash' : 'Rejected · Insufficient shares'
  if (order.checked && !order.quoteTime) return 'Waiting for a fresh quote'
  return order.kind === 'open' ? 'Queued' : 'Watching'
}

export function useCancelOrder(notify: (message: string) => void) {
  const tr = useText()

  return useMutation({
    mutationFn: (id: string) => api('orders/' + id + '/cancel?feed=market', {}),
    onSuccess: () => notify(tr('Order cancelled')),
    onError: (e) => notify(e.message),
    onSettled: () => client.invalidateQueries({ queryKey: ['portfolio'] }),
  })
}
export function Orders({
  orders,
  history,
  select,
  notify,
}: {
  orders: MarketOrder[]
  history: boolean
  select: (symbol: string) => void
  notify: (message: string) => void
}) {
  const tr = useText()

  const [showPast, toggle] = useState(false)
  const cancel = useCancelOrder(notify)
  if (!orders.length) return null
  const pending = orders.filter((o) => o.status === 'pending')
  const past = orders.filter((o) => o.status !== 'pending')
  const expanded = history || showPast
  return (
    <section aria-label={tr('Market orders')} className="card order-book">
      <div className="spread">
        <h2 className="row">
          <Clock3 className="i" />
          {tr('Pending orders ')}
          <span>{pending.length}</span>
        </h2>
        {!history && past.length > 0 && (
          <button className="link" onClick={() => toggle(!showPast)} aria-expanded={expanded}>
            {expanded ? tr('Hide past orders') : tr('Past orders (') + past.length + ')'}
          </button>
        )}
      </div>
      {pending.length > 0 && <NextOpen />}
      {pending.length > 0 && (
        <small>{tr('Pending buys reduce buying power until filled, cancelled or rejected.')}</small>
      )}
      {(expanded ? [...pending, ...past] : pending).map((o) => (
        <div className="order-row" key={o.id}>
          <button onClick={() => select(o.symbol)}>
            <Mark symbol={o.symbol} />
            {o.symbol}
          </button>
          <strong className={o.side === 'Buy' ? 'up' : 'down'}>
            {tr(o.side)} {o.shares}
          </strong>
          <div>
            {description(o, tr)}
            {o.status === 'pending' && !!o.reservedCash && (
              <small>
                {tr('Reserved cash')} {usd(o.reservedCash)}
              </small>
            )}
            {o.kind === 'percent' && (
              <small>
                {relative(o.direction!, o.bps!)}
                {tr(' from ')}
                {tr(source(o.reference!)).toLowerCase()} {usd(o.base!)}
              </small>
            )}
          </div>
          <div className={o.status === 'rejected' ? 'down' : ''}>
            {tr(result(o, tr))}
            <small>
              {o.resolved
                ? when(o.resolved)
                : o.checked
                  ? tr('Checked ') + when(o.checked)
                  : tr('Created ') + when(o.created)}
            </small>
          </div>
          {o.status === 'pending' && (
            <button className="cancel-order" disabled={cancel.isPending} onClick={() => cancel.mutate(o.id)}>
              {tr('Cancel order')}
            </button>
          )}
        </div>
      ))}
    </section>
  )
}
