import { Simulator } from './Rates'
import { useText } from './i18n'
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, client } from './api'
import { Modal, Pair } from './ui'
import type { Profile, Usage, Language, Feed } from '../shared'

function UsagePanel() {
  const tr = useText()

  const data = useQuery({ queryKey: ['usage'], queryFn: () => api<Usage>('usage'), staleTime: 0 })
  if (!data.data) return <p>{data.error?.message || tr('Loading visitor counts…')}</p>
  return (
    <section className="analytics">
      <h3>{tr('Site activity')}</h3>
      <p>
        {data.data.registered}
        {tr(' registered accounts')}
      </p>
      <table>
        <thead>
          <tr>
            <th>UTC</th>
            <th>{tr('Browsers')}</th>
            <th>{tr('Loads')}</th>
            <th>{tr('Users')}</th>
            <th>{tr('Fills')}</th>
          </tr>
        </thead>
        <tbody>
          {data.data.periods.map((row) => (
            <tr key={row.days}>
              <td>{row.days === 1 ? tr('Today') : row.days + 'd'}</td>
              <td>{row.browsers}</td>
              <td>{row.loads}</td>
              <td>{row.users}</td>
              <td>{row.trades}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        {tr(
          'Browsers use a random local ID. Users count distinct accounts that opened the app while signed in. Clearing storage or using multiple devices can affect estimates.',
        )}
      </small>
    </section>
  )
}

export function Account({
  profile,
  close,
  current,
  switchAccount,
  advanced,
}: {
  profile: Profile
  close: () => void
  current: Feed | 'cad'
  switchAccount: (next: Feed | 'cad') => void
  advanced: (page: 'History' | 'Replay') => void
}) {
  const tr = useText()

  const [name, setName] = useState(profile.user?.name ?? '')
  const [language, setLanguage] = useState<Language>(profile.language ?? 'en')
  const [published, publish] = useState(!!profile.published)
  const [shareHistory, setShareHistory] = useState(!!profile.shareHistory)
  const [shareResults, setShareResults] = useState(!!profile.shareResults)
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!profile.user || busy) return
    setBusy(true)
    setError('')
    try {
      const updated = await api<{
        name: string
        language: Language
        published: boolean
        shareHistory: boolean
        shareResults: boolean
      }>('profile', {
        name,
        language,
        published,
        shareHistory: published && shareHistory,
        shareResults: published && shareHistory && shareResults,
        shareValue: published ? true : undefined,
      })
      await client.cancelQueries({ queryKey: ['me'] })
      client.setQueryData<Profile>(['me'], {
        ...profile,
        user: { ...profile.user, name: updated.name },
        language: updated.language,
        published: updated.published,
        shareHistory: updated.shareHistory,
        shareResults: updated.shareResults,
      })
      await client.invalidateQueries({ queryKey: ['rankings'] })
      close()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const [create, setCreate] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function run(path: string, body: unknown) {
    setBusy(true)
    setError('')
    try {
      const data = await api<{ url?: string }>('auth/' + path, body)
      if (data.url) {
        location.assign(data.url)
        return
      }
      client.clear()
      if (path === 'sign-out') window.history.replaceState(null, '', location.pathname + location.search)
      location.reload()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    void run(create ? 'sign-up/email' : 'sign-in/email', fields)
  }
  const { user } = profile
  async function select(next: Feed | 'cad') {
    if (!user || busy || current === next) return
    if (next === 'cad' && !profile.hasCad) {
      setBusy(true)
      setError('')
      try {
        await api('cad/open', {})
        client.setQueryData<Profile>(['me'], (old) => old && { ...old, hasCad: true })
        await client.invalidateQueries({ queryKey: ['cad', user.id] })
      } catch (err) {
        setError((err as Error).message)
        return
      } finally {
        setBusy(false)
      }
    }
    switchAccount(next)
  }
  const [resetting, setResetting] = useState(false)
  const accountName = current === 'cad' ? 'RBC GoSmart' : tr(current === 'market' ? 'US Market' : 'Practice')
  async function reset() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api('reset', { account: current, confirm: 'RESET' })
      client.clear()
      location.reload()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  if (user && resetting)
    return (
      <Modal title={tr('Reset account') + ' · ' + accountName} close={() => setResetting(false)} busy={busy}>
        <p>
          {tr('Restore starting cash')} · {current === 'cad' ? 'C$100,000' : 'US$100,000'}
        </p>
        <p>
          {tr(
            'This permanently clears positions, orders, income, fees and trade history for this account only. Your watchlist, profile and other accounts stay unchanged.',
          )}
        </p>
        {error && <p role="alert">{tr(error)}</p>}
        <button disabled={busy} className="link" onClick={() => setResetting(false)}>
          {tr('Cancel')}
        </button>
        <button disabled={busy} className="primary destructive" onClick={reset}>
          {tr('Confirm reset')}
        </button>
      </Modal>
    )
  return (
    <Modal
      title={user ? tr('My account') : create ? tr('Create account') : tr('Sign in')}
      close={close}
      busy={busy}
    >
      {user ? (
        <>
          <section>
            <h3>{tr('Trading accounts')}</h3>
            {(
              [
                ['market', tr('US Market'), 'USD · ' + tr('United States')],
                ['cad', 'RBC GoSmart', profile.hasCad ? 'CAD · ' + tr('Canada') : 'CAD · C$100,000'],
                ['practice', tr('Practice'), 'USD · ' + tr('Simulated prices')],
              ] as const
            ).map(([id, title, subtitle]) => (
              <button
                className="accountChoice"
                key={id}
                disabled={busy || current === id}
                aria-current={current === id}
                onClick={() => void select(id)}
              >
                <span>
                  {title}
                  <small>{subtitle}</small>
                </span>
                <strong>
                  {current === id
                    ? tr('✓ Active')
                    : id === 'cad' && !profile.hasCad
                      ? tr('+ Open account')
                      : tr('Switch')}
                </strong>
              </button>
            ))}
            {(current !== 'cad' || profile.hasCad) && (
              <button
                className="reset-link"
                disabled={busy}
                onClick={() => {
                  setError('')
                  setResetting(true)
                }}
              >
                {tr('Reset account')} · {accountName}
              </button>
            )}
          </section>
          <form className="profile-form" onSubmit={save}>
            <label>
              {tr('Display name')}
              <input required value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              {tr('Language / 语言')}
              <select value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
                <option value="en">English</option>
                <option value="zh-CN">简体中文</option>
              </select>
            </label>
            <div>
              <label className="publish">
                <input
                  type="checkbox"
                  checked={published}
                  onChange={(e) => {
                    publish(e.target.checked)
                    if (!e.target.checked) {
                      setShareHistory(false)
                      setShareResults(false)
                    }
                  }}
                  aria-describedby="visibility"
                />
                {tr('Show me in public rankings')}
              </label>
              <small id="visibility">
                {tr(
                  'Anyone can see your rank, display name, total Market portfolio value, long and short holding symbols and pending buy and sell rules. Cash and share counts are omitted. Trade history is optional.',
                )}
              </small>
            </div>
            {published && (
              <div>
                <label className="publish">
                  <input
                    type="checkbox"
                    checked={shareHistory}
                    onChange={(e) => {
                      setShareHistory(e.target.checked)
                      if (!e.target.checked) setShareResults(false)
                    }}
                    aria-describedby="share-details"
                  />
                  {tr('Share Market trade history')}
                </label>
                <small id="share-details">
                  {tr(
                    'Anyone can see past and future fills including symbol, buy, sell, short or cover, price and time. Share counts are omitted.',
                  )}
                </small>
              </div>
            )}
            {published && shareHistory && (
              <div>
                <label className="publish">
                  <input
                    type="checkbox"
                    checked={shareResults}
                    onChange={(e) => setShareResults(e.target.checked)}
                    aria-describedby="result-details"
                  />
                  {tr('Share realized gains and losses')}
                </label>
                <small id="result-details">
                  {tr(
                    'Show dollar and percentage results for past and future Market sells and covers. Viewers may infer trade sizes and average costs.',
                  )}
                </small>
              </div>
            )}
            <button type="submit" className="primary" disabled={busy || !name.trim()}>
              {tr('Save profile')}
            </button>
          </form>
          <details className="advanced">
            <summary>{tr('Advanced')}</summary>
            <Simulator />
            <button className="link" disabled={busy} onClick={() => advanced('History')}>
              {tr('History')}
            </button>
            <button className="link" disabled={busy} onClick={() => advanced('Replay')}>
              {tr('Replay')}
            </button>
            <small>{tr('Practice on historical daily closes in a separate account.')}</small>
          </details>
          <div className="details">
            <Pair label={tr('Email')}>{user.email}</Pair>
            <small>
              {tr('Account ID')}
              <br />
              <code>{user.id}</code>
            </small>
          </div>
          {profile.admin && <UsagePanel />}
          <button disabled={busy} className="link sign-out" onClick={() => run('sign-out', {})}>
            {tr('Sign out')}
          </button>
        </>
      ) : (
        <>
          <p className="dim">
            {tr('Save your watchlist and paper trades. Each account starts with $100,000 in virtual cash.')}
          </p>
          {profile.github ? (
            <button
              className="primary"
              disabled={busy}
              onClick={() => run('sign-in/social', { provider: 'github', callbackURL: location.origin })}
            >
              {tr('Continue with GitHub')}
            </button>
          ) : (
            <form onSubmit={submit}>
              {create && (
                <label>
                  {tr('Name')}
                  <input name="name" required maxLength={64} autoComplete="name" />
                </label>
              )}
              <label>
                {tr('Email')}
                <input name="email" type="email" autoComplete="email" required />
              </label>
              <label>
                {tr('Password')}
                <input
                  name="password"
                  type="password"
                  required
                  minLength={10}
                  maxLength={128}
                  autoComplete={create ? 'new-password' : 'current-password'}
                  placeholder={tr('At least 10 characters')}
                />
              </label>
              <button type="submit" className="primary" disabled={busy}>
                {busy ? tr('Please wait…') : create ? tr('Create account') : tr('Sign in')}
              </button>
              <button
                type="button"
                className="link"
                onClick={() => {
                  setCreate(!create)
                  setError('')
                }}
              >
                {create ? tr('Already registered? Sign in') : tr('New here? Create account')}
              </button>
            </form>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="down">
          {tr(error)}
        </p>
      )}
    </Modal>
  )
}
