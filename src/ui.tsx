import { useText } from './i18n'
import { useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, X, Star, Search as Glass } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { percent, usd, type Instrument, type Feed } from '../shared'

const marks: Record<string, [string, string, string]> = {
  NVDA: ['nvidia', '#111', '#83cf00'],
  TSLA: ['tesla', '#e52535', 'white'],
  PLTR: ['palantir', '#131820', 'white'],
  AAPL: ['apple', '#101118', 'white'],
  AMD: ['amd', '#17181b', 'white'],
  AMZN: ['amazon', '#162337', '#ffad33'],
  INTC: ['intel', '#0571c5', 'white'],
  META: ['meta', '#e9f2ff', '#0866ff'],
}
export function Mark({ symbol }: { symbol: string }) {
  const m = marks[symbol]
  return m ? (
    <span className="mark" style={{ background: m[1] }}>
      <svg viewBox="0 0 24 24" fill={m[2]} aria-hidden>
        <use href={'/marks.svg#' + m[0]} />
      </svg>
    </span>
  ) : (
    <span className="mark letters" aria-hidden>
      {symbol.slice(0, 2)}
    </span>
  )
}
export function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="spread">
      <span className="dim">{label}</span>
      <b>{children}</b>
    </div>
  )
}
export function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <small>{label}</small>
      <b>{children}</b>
    </div>
  )
}
export function Change({ value, base, cad = false }: { cad?: boolean; value: number; base: number }) {
  return (
    <span className={value < 0 ? 'down' : 'up'}>
      {value > 0 ? '+' : ''}
      {cad ? (value < 0 ? '-C' : 'C') + usd(Math.abs(value)) : usd(value)}
      <span className="percent">{percent(value / base)}</span>
    </span>
  )
}
export function Save({
  symbol,
  saved,
  onSave,
}: {
  symbol: string
  saved: boolean
  onSave: (symbol: string) => void
}) {
  const tr = useText()

  return (
    <button
      className={'star ' + (saved ? 'on' : '')}
      onClick={() => onSave(symbol)}
      aria-pressed={saved}
      aria-label={tr(saved ? 'Remove ' : 'Save ') + symbol + tr(saved ? ' from watchlist' : ' to watchlist')}
    >
      <Star className="i" />
    </button>
  )
}
export function Modal({
  title,
  close,
  children,
  busy = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  busy?: boolean
}) {
  const tr = useText()

  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="spread">
        <h2>{title}</h2>
        <button className="close" onClick={close} disabled={busy} aria-label={tr('Close')}>
          <X className="i" />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Search({
  feed,
  select,
  switchFeed,
}: {
  feed: Feed | 'cad'
  select: (symbol: string) => void
  switchFeed: () => void
}) {
  const tr = useText()

  const [value, set] = useState(''),
    [term, setTerm] = useState(''),
    [open, toggle] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !document.querySelector('dialog[open]') &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [])
  useEffect(() => {
    const id = setTimeout(() => setTerm(value.trim()), 280)
    return () => clearTimeout(id)
  }, [value])
  const results = useQuery({
    queryKey: ['search', feed, term],
    queryFn: () =>
      api<Instrument[]>(
        (feed === 'cad' ? 'cad/search?q=' : 'search?feed=' + feed + '&q=') + encodeURIComponent(term),
      ),
    enabled: !!term && open,
    staleTime: 60000,
  })
  function pick(s: string) {
    select(s)
    set('')
    toggle(false)
    input.current?.blur()
  }
  const ready = term === value.trim()
  return (
    <div
      className="search row"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          toggle(false)
          input.current?.blur()
        }
      }}
    >
      <Glass className="i" />
      <input
        ref={input}
        value={value}
        onChange={(e) => {
          set(e.target.value)
          toggle(true)
        }}
        onFocus={() => toggle(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && ready && results.data?.length) pick(results.data[0].symbol)
        }}
        placeholder={tr('Search symbol or company')}
        aria-label={tr('Search symbol or company')}
        maxLength={60}
      />
      <kbd>/</kbd>
      {open && value.trim() && (
        <div id="results" className="card">
          {!ready || results.isPending ? (
            <div className="empty">{tr('Searching…')}</div>
          ) : results.data?.length ? (
            results.data.map((s) => (
              <button className="result" key={s.symbol} onClick={() => pick(s.symbol)}>
                <Mark symbol={s.symbol} />
                {s.symbol}
                <span className="dim">{s.name}</span>
              </button>
            ))
          ) : (
            <div className="empty">
              {results.error
                ? tr('Search unavailable.')
                : feed === 'practice'
                  ? tr('No match in the Practice list.')
                  : feed === 'cad'
                    ? tr('No matching companies.')
                    : tr('No US stocks or ETFs found.')}
              {feed === 'cad' && /^[A-Z0-9][A-Z0-9-]{0,17}(\.(TO|V|NE|CN))?$/i.test(term) && (
                <button
                  className="link"
                  onClick={() => pick(term.toUpperCase() + (term.includes('.') ? '' : '.TO'))}
                >
                  {tr('Try ticker')} {term.toUpperCase()}
                </button>
              )}
              {feed === 'market' && /^[A-Z][A-Z0-9-]{0,11}$/i.test(term) && (
                <button className="link" onClick={() => pick(term.toUpperCase())}>
                  {tr('Look up ')}
                  {term.toUpperCase()}
                  {tr(' directly')}
                </button>
              )}
            </div>
          )}
          {feed === 'practice' && ready && !results.isPending && (
            <button
              className="link market-search"
              onClick={() => {
                switchFeed()
                input.current?.focus()
              }}
            >
              {tr('Search more stocks and ETFs in Market data')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function MarketShortcuts({ total }: { total: boolean }) {
  const tr = useText()
  return (
    <>
      {!total && (
        <button
          className="link tradeJump"
          onClick={() => document.querySelector('.layout .ticket')?.scrollIntoView({ block: 'center' })}
        >
          {tr('Buy')} / {tr('Sell')} ↓
        </button>
      )}
      <button id="jump" className="link" onClick={() => document.getElementById('list')?.scrollIntoView()}>
        {tr('Stock list ')}
        <ChevronDown className="i" />
      </button>
    </>
  )
}

// A user selection may resolve from cache or finish after navigation.
// Consume each request once so background quote refreshes never move focus.
export function useChartNavigation(active: boolean, loading: boolean) {
  const [request, setRequest] = useState(0)
  const handled = useRef(0)
  useLayoutEffect(() => {
    if (handled.current === request || (active && loading)) return
    handled.current = request
    if (!active) return
    const panel = document.querySelector('.layout .quote')
    panel?.querySelector<HTMLElement>('.chart')?.focus({ preventScroll: true })
    panel?.scrollIntoView({ block: 'start' })
  }, [active, loading, request])
  return () => setRequest((n) => n + 1)
}
