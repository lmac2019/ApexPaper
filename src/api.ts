import { QueryClient, queryOptions } from '@tanstack/react-query'
import type { Feed, Period, Quote } from '../shared'

export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 12000, refetchOnWindowFocus: true } },
})
class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  )
  const json = await res.json().catch(() => null)
  if (!res.ok || !json) {
    if (res.status === 401 && !path.startsWith('auth')) void client.invalidateQueries({ queryKey: ['me'] })
    const failure = json as { message?: string; error?: string } | null
    throw new RequestError(failure?.message || failure?.error || 'Request failed. Try again.', res.status)
  }
  return json as T
}
export function quoteOptions(feed: Feed | 'cad', symbol: string, period: Period = '1D') {
  return queryOptions({
    queryKey: ['quote', feed, symbol, period],
    // Retry only a transient Practice read. Never resubmit an order or retry rate limits.
    retry: (attempt, error) =>
      feed === 'practice' && attempt === 0 && error instanceof RequestError && error.status >= 500,
    retryDelay: 600,
    queryFn: () =>
      api<Quote>(
        (feed === 'cad' ? 'cad/quote?' : 'quote?') +
          new URLSearchParams(feed === 'cad' ? { symbol, period } : { feed, symbol, period }),
      ),
  })
}
export function countVisit() {
  // One count per app load. No third-party analytics or browser fingerprint.
  try {
    const key = 'apex-visitor'
    const browser = localStorage.getItem(key) || crypto.randomUUID()
    localStorage.setItem(key, browser)
    void api('visit', { browser }).catch(() => {})
  } catch {
    /* Browsing still works when storage is disabled. */
  }
}
