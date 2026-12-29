import { TotalChart } from './TotalChart'
import { usdDayChange, tradePeriod } from './equity'
import { refreshDelay } from './marketCalendar'
import { Cad, type CadPage } from './Cad'
import { useText, LanguageContext } from './i18n'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider, useQuery, useQueries, useMutation } from '@tanstack/react-query'
import {
  BriefcaseBusiness,
  ChartNoAxesCombined,
  ChartColumn,
  ChevronDown,
  CircleHelp,
  Trophy,
  Moon,
  Sun,
} from 'lucide-react'
import '@fontsource-variable/inter/wght.css'
import './styles.css'
import {
  buyingPower,
  type Feed,
  type Period,
  type Portfolio,
  type Profile,
  type Summary,
  type RankedStock,
  initialCash,
  usd,
} from '../shared'
import { api, client, countVisit, quoteOptions } from './api'
import { Account } from './Account'
import { Analyze, type BrowsePosition } from './Analyze'
import { Chart } from './Chart'
import { useListings } from './discovery'
import { List } from './List'
import { Rankings } from './Rankings'
import './profiles.css'
import { Replay } from './Replay'
import { Records, type Page } from './Records'
import { Orders } from './Orders'
import { Trade } from './Trade'
import { Change, Metric, Modal, Search } from './ui'

const empty: Portfolio = { cash: initialCash, positions: [], favorites: [], trades: [] }
const pages = {
  Markets: ChartNoAxesCombined,
  Analyze: ChartColumn,
  Portfolio: BriefcaseBusiness,
  Rankings: Trophy,
}
type View = 'CAD' | Page | 'Analyze' | 'Replay' | 'Rankings'
function currentView(): View {
  if (/^#cad(?:\/|$)/.test(location.hash)) return 'CAD'
  if (location.hash === '#portfolio') return 'Portfolio'
  if (location.hash === '#history') return 'History'
  if (location.hash === '#rankings') return 'Rankings'
  return location.hash === '#analyze' ? 'Analyze' : location.hash === '#replay' ? 'Replay' : 'Markets'
}
function currentCadPage(): CadPage {
  switch (location.hash) {
    case '#cad/analyze':
      return 'Analyze'
    case '#cad/portfolio':
      return 'Portfolio'
    case '#cad/history':
      return 'History'
    default:
      return 'Markets'
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem('apex-' + key, value)
  } catch {}
}
function recall(key: string) {
  try {
    return localStorage.getItem('apex-' + key)
  } catch {
    return null
  }
}

function Dashboard({ profile }: { profile: Profile }) {
  const tr = useText()

  const user = profile.user
  useEffect(() => {
    document.documentElement.lang = profile.language ?? 'en'
  }, [profile.language])
  const [dark, setDark] = useState(() => recall('theme') === 'dark')
  const accountKey = 'account-' + user?.id
  const [searchSlot, setSearchSlot] = useState<HTMLDivElement | null>(null)
  const [cadPage, setCadPage] = useState<CadPage>(currentCadPage)
  const [page, setPage] = useState<View>(() =>
    user && !location.hash && recall(accountKey) === 'cad' ? 'CAD' : currentView(),
  )
  const cadSelected = page === 'CAD' || (page === 'Rankings' && !!user && recall(accountKey) === 'cad')
  useEffect(() => {
    if (user && page === 'CAD') {
      remember(accountKey, 'cad')
      if (!location.hash) window.history.replaceState(null, '', '#cad')
    }
  }, [page, user])
  const [browse, setBrowse] = useState<BrowsePosition>()
  const [feed, setFeed] = useState<Feed>(() => {
    const f = recall('trading-feed')
    return f === 'market' || f === 'practice' ? f : profile.defaultFeed
  })
  const [symbol, change] = useState(() => recall(feed + '-symbol') || 'NVDA')
  const [replaySymbol, setReplaySymbol] = useState(symbol)
  const [showTotal, setTotal] = useState(false)
  const [period, setPeriod] = useState<Period>('1D')
  // Each range has its own query. Keep selections even while a new chart loads.
  const [selected, setSelected] = useState<string[]>([])
  const [help, showHelp] = useState(false)
  const [auto, toggle] = useState(() => recall('polling') === 'on'),
    [account, open] = useState(false),
    [message, notify] = useState('')
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    remember('theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => notify(''), 3700)
    return () => clearTimeout(timer)
  }, [message])
  function toggleAuto() {
    remember('polling', auto ? 'off' : 'on')
    toggle(!auto)
  }
  const active = page === 'Markets'
  const analyzing = page === 'Analyze'
  useEffect(() => {
    function navigate() {
      setCadPage(currentCadPage())
      setPage(currentView())
      if (user) remember(accountKey, currentView() === 'CAD' ? 'cad' : 'usd')
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [accountKey, user])
  const portfolio = useQuery({
    queryKey: ['portfolio', user?.id, feed],
    queryFn: () => api<Portfolio>('portfolio?feed=' + feed),
    enabled: !!user && page !== 'CAD' && page !== 'Replay' && page !== 'Rankings',
    refetchInterval: 60000,
  })
  const data = portfolio.data ?? empty
  const key = 'feed=' + feed
  const ranking = useQuery({
    queryKey: ['active', feed],
    queryFn: () => api<RankedStock[]>('active?' + key),
    enabled: active || analyzing,
    staleTime: 60000,
    refetchInterval: () => refreshDelay(feed, auto && active),
    refetchOnWindowFocus: active,
  })
  const listings = useListings(ranking.data ?? [], feed === 'market')
  const stock = useQuery({
    ...quoteOptions(feed, symbol, period),
    enabled: active && !showTotal,
    refetchInterval: () => refreshDelay(feed, auto),
  })
  const monitored =
    page === 'CAD' || page === 'Replay' || page === 'Rankings'
      ? []
      : [
          ...new Set([
            ...data.positions.map((p) => p.symbol),
            ...data.favorites,
            ...data.trades
              .filter(
                (t) =>
                  (t.short ? t.side === 'Buy' : t.side === 'Sell') && Date.now() - t.quoteTime < 7 * 86400000,
              )
              .map((t) => t.symbol),
            ...(active ? data.trades.slice(0, 3).map((t) => t.symbol) : []),
          ]),
        ]
  const prices = useQueries({
    queries: monitored.map((s) => ({
      ...quoteOptions(feed, s),
      refetchInterval: () => refreshDelay(feed, auto),
    })),
  })
  const marks = new Map<string, Summary>()
  function add(s: NonNullable<typeof stock.data>) {
    const step = Math.ceil(s.points.length / 48)
    marks.set(s.symbol, { ...s, trend: s.points.filter((_, i) => i % step === 0).map((p) => p.price) })
  }
  for (const price of prices) if (price.data && !price.isError) add(price.data)
  if (stock.data && !stock.isError && active && period === '1D') add(stock.data)
  const complete = data.positions.every((p) => marks.has(p.symbol)) && (!user || !!portfolio.data)
  const holding = data.positions.find((p) => p.symbol === symbol)
  const value =
    data.cash + data.positions.reduce((sum, p) => sum + p.shares * (marks.get(p.symbol)?.price ?? 0), 0)

  const quotes = new Map(
    prices.flatMap((r) => (r.data && !r.isError ? [[r.data.symbol, r.data] as const] : [])),
  )
  const daily = complete ? usdDayChange(data, quotes, value, feed === 'practice') : null
  const favorite = useMutation({
    mutationFn: (symbol: string) => api('favorite', { symbol, save: !data.favorites.includes(symbol) }),
    onSuccess: async (_, s) => {
      notify(data.favorites.includes(s) ? s + tr(' removed from watchlist') : s + tr(' saved to watchlist'))
      await client.invalidateQueries({ queryKey: ['portfolio'] })
    },
    onError: (e) => notify(e.message),
  })
  function save(s: string) {
    if (!user) return open(true)
    if (!favorite.isPending) favorite.mutate(s)
  }
  function goCad(next: CadPage) {
    const hash = next === 'Markets' ? '#cad' : '#cad/' + next.toLowerCase()
    if (location.hash !== hash) window.history.pushState(null, '', hash)
    setCadPage(next)
    setPage('CAD')
    if (user) remember(accountKey, 'cad')
    window.scrollTo({ top: 0 })
  }
  function go(p: View, usd = false) {
    if (p === 'CAD') return goCad('Markets')
    if (!usd && cadSelected && p !== 'Rankings' && p !== 'Replay') return goCad(p)
    if (user && (usd || p === 'Replay')) remember(accountKey, 'usd')
    if (!user && (p === 'Portfolio' || p === 'History')) return open(true)
    if (p === 'Replay' && page !== 'Replay') setReplaySymbol(symbol)
    const hash = p === 'Markets' ? '' : '#' + p.toLowerCase()
    const url = location.pathname + location.search + hash
    if (
      hash !== location.hash &&
      (page === 'CAD' || analyzing || p === 'Analyze' || p === 'Rankings' || page === 'Rankings')
    )
      window.history.pushState(null, '', url)
    else window.history.replaceState(null, '', url)
    setPage(p)
    window.scrollTo({ top: 0 })
  }
  function select(s: string, time?: number) {
    setTotal(false)
    change(s)
    remember(feed + '-symbol', s)
    setPeriod(tradePeriod(time))
    go('Markets')
  }
  function switchFeed() {
    setTotal(false)
    const next = feed === 'market' ? 'practice' : 'market'
    setFeed(next)
    setBrowse(undefined)
    remember('trading-feed', next)
    // Open the real chart of the practice symbol. On the return trip,
    // restore the saved practice symbol since its catalogue is smaller.
    if (next === 'market') remember('market-symbol', symbol)
    else change(recall('practice-symbol') || 'NVDA')
    notify(
      next === 'market'
        ? tr('Market account · Quotes may be delayed')
        : tr('Practice account · Simulated prices'),
    )
  }
  const totalChart = (
    <TotalChart
      account={feed}
      ledger={data}
      value={complete ? value : null}
      daily={daily}
      auto={auto}
      toggle={toggleAuto}
      refresh={() => {
        void portfolio.refetch()
        prices.forEach((r) => void r.refetch())
      }}
    />
  )
  const label = feed === 'market' ? tr('Market data') : tr('Practice')
  return (
    <>
      <header>
        <div className="row wrap">
          <button className="brand" onClick={() => go('Markets')}>
            <img src="/apex.svg" width="34" height="34" alt="" />
            ApexPaper
          </button>
          <nav>
            {(Object.keys(pages) as (keyof typeof pages)[]).map((p) => {
              const Icon = pages[p]
              return (
                <button
                  className={
                    (page === 'CAD' ? (cadPage === 'History' ? 'Portfolio' : cadPage) : page) === p
                      ? 'active'
                      : ''
                  }
                  key={p}
                  onClick={() => go(p)}
                >
                  <Icon className="i" />
                  {tr(p)}
                </button>
              )
            })}
          </nav>
          {page === 'CAD' ? (
            <div style={{ display: 'contents' }} ref={setSearchSlot} />
          ) : (
            <Search
              feed={page === 'Replay' ? 'market' : feed}
              select={page === 'Replay' ? setReplaySymbol : select}
              switchFeed={switchFeed}
            />
          )}
          <div className="tools row">
            <button
              id="theme"
              aria-label={tr('Dark mode')}
              aria-pressed={dark}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun className="i" /> : <Moon className="i" />}
            </button>
            <button
              className={user ? 'avatar' : 'signin'}
              aria-label={user ? tr('My account') : tr('Sign in')}
              onClick={() => open(true)}
            >
              {user ? user.name.slice(0, 2).toUpperCase() : tr('Sign in')}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {user && (
          <button className="accountSwitch" aria-haspopup="dialog" onClick={() => open(true)}>
            <span aria-hidden="true">⇄</span>
            <span>
              <small>{cadSelected ? 'CAD · RBC GoSmart' : 'USD · ' + label}</small>
              <strong>{tr(profile.hasCad || cadSelected ? 'Switch account' : '+ Open CAD account')}</strong>
            </span>
            <span aria-hidden="true">⌄</span>
          </button>
        )}
        {page === 'CAD' ? (
          <Cad
            searchSlot={searchSlot}
            page={cadPage}
            go={goCad}
            auto={auto}
            toggleAuto={toggleAuto}
            key={user?.id}
            owner={user?.id}
            login={() => open(true)}
          />
        ) : page === 'Rankings' && cadSelected ? (
          <section className="card empty">
            <h2>{tr('Private CAD account')}</h2>
            <p>{tr('Rankings use your USD Market account only.')}</p>
          </section>
        ) : page === 'Rankings' ? (
          <Rankings published={profile.published} settings={() => open(true)} />
        ) : page === 'Replay' ? (
          <Replay
            key={replaySymbol}
            symbol={replaySymbol}
            owner={user?.id}
            login={() => open(true)}
            notify={notify}
          />
        ) : (
          <>
            <div className="spread intro">
              <div className="row">
                <h1>{tr(page)}</h1>
                <button
                  className="badge"
                  title={tr('Choose a trading mode')}
                  aria-label={tr('Switch feed. Current feed ') + label}
                  onClick={feed === 'market' ? () => showHelp(true) : switchFeed}
                >
                  {label}
                  <ChevronDown size={14} />
                </button>
                <button
                  className="feed-help"
                  aria-label={tr('How do Practice and Market data differ?')}
                  onClick={() => showHelp(true)}
                >
                  <CircleHelp size={17} />
                </button>
              </div>
              {active && (
                <button
                  id="jump"
                  className="link"
                  onClick={() => document.getElementById('list')?.scrollIntoView()}
                >
                  {tr('Stock list ')}
                  <ChevronDown className="i" />
                </button>
              )}
              <div className="row summary">
                <Metric label={tr('Portfolio value')}>{complete ? usd(value) : '—'}</Metric>
                <Metric label={tr('Total return')}>
                  {complete ? <Change value={value - initialCash} base={initialCash} /> : '—'}
                </Metric>
                {user && (
                  <Metric label={tr('Day change')}>
                    {daily === null ? '—' : <Change value={daily} base={value - daily} />}
                  </Metric>
                )}
                <Metric label={tr('Buying power')}>
                  {user && !portfolio.data ? '—' : usd(buyingPower(data))}
                </Metric>
              </div>
            </div>
            {portfolio.isError && (
              <p role="alert" className="notice">
                {tr('Account unavailable.')}{' '}
                <button className="link" onClick={() => portfolio.refetch()}>
                  {tr('Reload')}
                </button>
              </p>
            )}
            {analyzing ? (
              <Analyze
                key={feed}
                feed={feed}
                {...listings}
                refreshing={ranking.isFetching}
                failed={ranking.isError}
                refresh={() => ranking.refetch()}
                resume={browse}
                select={(id, position) => {
                  setBrowse(position)
                  select(id)
                }}
                save={save}
                portfolio={data}
                accountStale={portfolio.isError || (!!user && !portfolio.data)}
                authenticated={!!user}
                login={() => open(true)}
                notify={notify}
              />
            ) : active ? (
              <div className="layout">
                <List
                  account={feed}
                  owner={user?.id}
                  auto={auto}
                  total={complete ? value : null}
                  onTotal={() => {
                    if (!user) return open(true)
                    setTotal(true)
                    window.scrollTo({ top: 0 })
                  }}
                  key={feed}
                  analyze={() => go('Analyze')}
                  {...listings}
                  status={
                    ranking.isPending
                      ? tr('Loading stocks…')
                      : ranking.isError
                        ? tr('Ranking unavailable. Try searching by symbol.')
                        : ''
                  }
                  prices={marks}
                  symbol={showTotal ? 'Total' : symbol}
                  select={select}
                  favorites={data.favorites}
                  save={save}
                />
                {showTotal ? (
                  totalChart
                ) : stock.data ? (
                  <Chart
                    key={'chart-' + feed + symbol}
                    feed={feed}
                    q={stock.data}
                    pending={(data.orders ?? []).filter((o) => o.status === 'pending' && o.symbol === symbol)}
                    trades={data.trades.filter((t) => t.symbol === symbol)}
                    period={period}
                    selected={selected}
                    toggleComparison={(s) =>
                      setSelected((prev) => (prev.includes(s) ? prev.filter((v) => v !== s) : [...prev, s]))
                    }
                    setPeriod={setPeriod}
                    polling={auto}
                    checkedAt={stock.dataUpdatedAt}
                    checking={stock.isFetching}
                    toggle={() => {
                      toggleAuto()
                      if (!auto) void stock.refetch()
                    }}
                    refresh={() => stock.refetch()}
                    stale={stock.isError}
                    saved={data.favorites.includes(symbol)}
                    onSave={save}
                  />
                ) : (
                  <section className="card quote empty center">
                    <h2>{symbol}</h2>
                    {stock.isPending ? (
                      tr('Loading chart…')
                    ) : (
                      <>
                        <p>{tr(stock.error?.message ?? '')}</p>
                        <button className="link" onClick={() => stock.refetch()}>
                          {tr('Retry quote')}
                        </button>
                        {period !== '1D' && (
                          <button className="link" onClick={() => setPeriod('1D')}>
                            {tr('Return to 1D')}
                          </button>
                        )}
                        <button className="link" onClick={switchFeed}>
                          {tr('Switch to ')}
                          {feed === 'market' ? tr('Practice').toLowerCase() : tr('market data')}
                        </button>
                      </>
                    )}
                  </section>
                )}
                {!showTotal && (
                  <Trade
                    key={'ticket-' + feed + symbol}
                    feed={feed}
                    quote={stock.data}
                    stale={stock.isError || portfolio.isError || (!!user && !portfolio.data)}
                    cash={buyingPower(data)}
                    owned={holding?.shares ?? 0}
                    basis={holding?.basis}
                    averageCost={holding?.shares ? Math.round(holding.basis / Math.abs(holding.shares)) : 0}
                    authenticated={!!user}
                    login={() => open(true)}
                    notify={notify}
                  />
                )}
              </div>
            ) : null}
            {page === 'Portfolio' && user && totalChart}
            {!analyzing && user && feed === 'market' && (
              <Orders
                orders={data.orders ?? []}
                select={select}
                history={page === 'History'}
                notify={notify}
              />
            )}
            {active && user && (
              <Records
                home
                more={() => go('Portfolio')}
                feed={feed}
                notify={notify}
                accountStale={portfolio.isError || !portfolio.data}
                portfolio={data}
                page="Portfolio"
                select={select}
                prices={marks}
              />
            )}
            {analyzing ? null : user ? (
              <Records
                key={feed + page}
                feed={feed}
                notify={notify}
                accountStale={portfolio.isError || !portfolio.data}
                portfolio={data}
                page={page}
                select={select}
                prices={marks}
              />
            ) : (
              <aside className="card bottom welcome spread">
                <div>
                  <h2>{tr('Start with $100,000 in virtual cash')}</h2>
                  <p className="dim">
                    {tr('Create a free account to save your positions, trades and watchlist.')}
                  </p>
                </div>
                <button className="link" onClick={() => open(true)}>
                  {tr('Sign in or register')}
                </button>
              </aside>
            )}
          </>
        )}
        <footer>
          <span>
            {tr('Paper trading only ·')}{' '}
            {page === 'Replay'
              ? tr('Yahoo Finance · Historical daily closes')
              : feed === 'practice' && page !== 'Rankings' && page !== 'CAD'
                ? tr('Simulated prices, available anytime')
                : tr('Yahoo Finance · Last prices may be delayed')}{' '}
            {page === 'CAD' ? '· CAD' : tr('· USD')}
          </span>
          {page === 'Replay' && (
            <button className="link" onClick={() => go('Markets')}>
              {tr('Back to markets')}
            </button>
          )}
        </footer>
        <small className="privacy">
          {tr('Market and Practice balances are separate. We count visits using a random browser ID.')}
        </small>
      </main>
      {message && (
        <div role="status" id="toast">
          {tr(message)}
        </div>
      )}
      {help && (
        <Modal title={tr('Trading modes')} close={() => showHelp(false)}>
          <p>{tr('Each mode uses virtual money and starts with a separate $100,000 balance.')}</p>
          <h3>{tr('Market data')}</h3>
          <p>
            {tr(
              'Trade on fresh quotes, queue orders for the next open, or set one-time price and percentage triggers. Pending orders are checked during regular US trading hours.',
            )}
          </p>
          <h3 style={{ marginTop: 22 }}>{tr('Practice')}</h3>
          <p>
            {tr('The original simulated prices and trades are still available in your Practice account.')}
          </p>
          <button
            className="link"
            onClick={() => {
              showHelp(false)
              switchFeed()
            }}
          >
            {tr('Switch to ')}
            {feed === 'practice' ? tr('Market data') : tr('Practice')}
          </button>
        </Modal>
      )}
      {account && (
        <Account
          profile={profile}
          current={cadSelected ? 'cad' : feed}
          switchAccount={(next) => {
            open(false)
            const destination =
              page === 'CAD' ? cadPage : page === 'Rankings' || page === 'Replay' ? 'Markets' : page
            if (next === 'cad') return goCad(profile.hasCad ? destination : 'Markets')
            if (next !== feed) {
              setFeed(next)
              remember('trading-feed', next)
              change(recall(next + '-symbol') || 'NVDA')
              setPeriod('1D')
              setSelected([])
              setTotal(false)
              setBrowse(undefined)
            }
            go(destination, true)
          }}
          advanced={(p) => {
            open(false)
            go(p)
          }}
          close={() => open(false)}
        />
      )}
    </>
  )
}
function App() {
  const profile = useQuery({ queryKey: ['me'], queryFn: () => api<Profile>('me'), staleTime: 60000 })
  if (!profile.data)
    return (
      <div className="empty">
        {profile.error ? (
          <>
            <p>Unable to open ApexPaper.</p>
            <button className="link" onClick={() => profile.refetch()}>
              Retry
            </button>
          </>
        ) : (
          'Opening ApexPaper…'
        )}
      </div>
    )
  return (
    <LanguageContext.Provider value={profile.data.language ?? 'en'}>
      <Dashboard key={profile.data.user?.id ?? 'guest'} profile={profile.data} />
    </LanguageContext.Provider>
  )
}
countVisit()
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
)
