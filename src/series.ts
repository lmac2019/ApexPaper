import { useQueries } from '@tanstack/react-query'
import { batchSize, type Point, type Period } from '../shared'
import { api } from './api'
import { refreshDelay, type Account } from './marketCalendar'

export function useSeries(
  account: Account,
  period: Period,
  symbols: string[],
  purpose: 'trend' | 'equity',
  auto: boolean,
) {
  const ids = [...new Set(symbols)]
  const queries = useQueries({
    queries: Array.from({ length: Math.ceil(ids.length / batchSize) }, (_, i) => {
      const group = ids.slice(i * batchSize, (i + 1) * batchSize).sort()
      const params = { account, period, purpose, symbols: group.join(',') }
      const venue = account === 'cad' && group.every((id) => !id.includes('.')) ? 'market' : account
      return {
        queryKey: ['series', params],
        queryFn: () => api<Record<string, Point[]>>('series?' + new URLSearchParams(params)),
        staleTime: 15000,
        refetchInterval: () => refreshDelay(venue, auto),
      }
    }),
  })
  const data: Record<string, Point[]> = {}
  for (const q of queries) if (q.data) Object.assign(data, q.data)
  return {
    data,
    checkedAt: Math.max(0, ...queries.map((q) => q.dataUpdatedAt)),
    checking: queries.some((q) => q.isFetching),
    pending: queries.some((q) => q.isPending),
    error: queries.some((q) => q.isError),
    refresh: () => queries.forEach((q) => void q.refetch()),
  }
}
