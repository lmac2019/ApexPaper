import { useText } from './i18n'
import { api } from './api'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import type { RankedStock } from '../shared'

export const indexNames: Record<string, string> = { SPY: 'S&P 500 ETF', QQQ: 'Nasdaq-100 ETF' }
export function withIndexFundsFirst(stocks: RankedStock[]) {
  const funds = Object.keys(indexNames).flatMap((key) => stocks.filter((s) => s.symbol === key))
  return [...funds, ...stocks.filter((s) => !indexNames[s.symbol])]
}

export const volume = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

type ListingPage = { next?: number | null; stocks: RankedStock[]; more: boolean; moreStocks: boolean }
export type Paging = { load: () => void; loading: boolean; error: boolean; moreStocks: boolean }
export function useListings(first: RankedStock[], market: boolean, canadian = false) {
  const session = Math.floor((first[0]?.time ?? 0) / 86400000)
  const pages = useInfiniteQuery({
    queryKey: ['discover', session, canadian],
    enabled: false,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api<ListingPage>((canadian ? 'cad/' : '') + 'discover?session=' + session + '&page=' + pageParam),
    getNextPageParam: (last, all) => (last.more ? (last.next ?? all.length) : undefined),
    staleTime: 60000,
  })
  if (!market || !session) return { stocks: first, paging: undefined }
  const entries = new Map(first.map((s) => [s.symbol, s]))
  for (const group of pages.data?.pages ?? [])
    for (const s of group.stocks) if (!entries.has(s.symbol)) entries.set(s.symbol, s)
  const last = pages.data?.pages.at(-1)
  const paging: Paging | undefined =
    last && !last.more
      ? undefined
      : {
          load: () => void pages.fetchNextPage({ cancelRefetch: false }),
          loading: pages.isFetching,
          error: pages.isError,
          moreStocks: last?.moreStocks ?? true,
        }
  return { stocks: [...entries.values()], paging }
}

// Render small slices from the current batch before requesting another page.
export function MoreRows({
  count,
  total,
  more,
  paging,
  manual = false,
}: {
  count: number
  total: number
  more: () => void
  paging?: Paging
  manual?: boolean
}) {
  const tr = useText()
  const ref = useRef<HTMLButtonElement>(null)
  const remote = count >= total
  const next = remote ? paging?.load : more
  const auto = !!next && (!remote || (!manual && !paging?.error && !paging?.loading))
  useEffect(() => {
    const button = ref.current
    if (!auto || !button || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          observer.disconnect()
          next?.()
        }
      },
      { root: button.closest('.rows'), rootMargin: '0px 0px 240px' },
    )
    observer.observe(button)
    return () => observer.disconnect()
  }, [count, total, auto, next])
  if (!next)
    return total ? (
      <small className="browse-end">
        {total === 1 ? tr('1 listing shown') : tr('All ') + total + tr(' listings shown')}
      </small>
    ) : null
  return (
    <button className="link browse-end" ref={ref} onClick={next} disabled={remote && paging?.loading}>
      {remote
        ? paging?.loading
          ? tr('Loading listings…')
          : paging?.error
            ? tr('Retry loading listings')
            : tr('Load more listings')
        : tr('Load more · ') + count + ' / ' + total}
    </button>
  )
}

export function Spark({ points, up }: { points: number[]; up: boolean }) {
  const min = Math.min(...points),
    span = Math.max(...points) - min || 1
  return (
    <svg
      width={58}
      height={30}
      viewBox="0 0 58 30"
      preserveAspectRatio="none"
      className={'spark ' + (up ? 'up' : 'down')}
      aria-hidden
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        points={points
          .map((p, i) => [(i * 57) / (points.length - 1), 27 - (24 * (p - min)) / span].join(','))
          .join(' ')}
      />
    </svg>
  )
}
