// Read-only checks through the Worker, using the same paths as the dashboard.
import assert from 'node:assert/strict'
const args = process.argv.slice(2)
const base = new URL(args.find((arg) => !arg.startsWith('--')) || 'http://localhost:3000')
async function read(path) {
  const response = await fetch(new URL('/api/' + path, base), {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.json()
}
const checks = {
  async quote() {
    const q = await read('quote?feed=market&symbol=NVDA&period=1D')
    assert.equal(q.symbol, 'NVDA')
    assert.ok(q.points.length && q.price > 0 && q.time > 0)
    return new Date(q.time).toISOString() + ' ' + (q.reason || 'Quote eligible at fetch time')
  },
  async search() {
    const rows = await read('search?feed=market&q=Apple')
    assert.ok(rows.some((row) => row.symbol === 'AAPL'))
    return 'AAPL found'
  },
  async active() {
    const list = await read('active?feed=market')
    assert.ok(list.length > 20 && list.every((s, i) => !i || s.volume <= list[i - 1].volume))
    assert.equal(new Set(list.map((s) => Math.floor(s.time / 86400000))).size, 1)
    assert.equal(new Set(list.map((s) => s.symbol)).size, list.length)
    for (const symbol of ['SPY', 'QQQ']) assert.ok(list.some((s) => s.symbol === symbol && s.type === 'ETF'))
    return list.length + ' distinct stocks and ETFs sorted by volume'
  },
}
if (args.includes('--analyze')) {
  for (const feed of ['market', 'practice']) {
    checks[feed + ' Analyze'] = async () => {
      const list = await read('active?feed=' + feed)
      const symbols = ['SPY', 'QQQ', 'NVDA', 'TSLA', 'AAPL', 'APP']
      const selected = symbols.map((id) => list.find((row) => row.symbol === id))
      assert.ok(selected.every((q) => q?.time && q.price > 0 && q.previous > 0))
      const asOf = selected[0].time
      const history = await read(
        'performance?' + new URLSearchParams({ feed, symbols: symbols.join(','), asOf: String(asOf) }),
      )
      for (const symbol of symbols) {
        const prices = history.find((item) => item.symbol === symbol)
        assert.ok(
          prices?.week > 0 && prices.year > 0 && prices.month.length > 10,
          symbol + ' missing history',
        )
      }
      return symbols.join(', ') + ' weekly, yearly and trend prices available'
    }
  }
}
if (args.includes('--ranges')) {
  for (const feed of ['market', 'practice']) {
    for (const [company, symbol] of [
      ['SpaceX', 'SPCX'],
      ['Anthropic', 'ANT'],
    ]) {
      checks[feed + ' ' + company] = async () => {
        const results = await read('search?feed=' + feed + '&q=' + company)
        assert.equal(results[0]?.symbol, symbol)
        const summary = []
        for (const period of ['1W', '1Y', '5Y', 'All']) {
          const q = await read('quote?' + new URLSearchParams({ feed, symbol, period }))
          assert.equal(q.symbol, symbol)
          assert.equal(q.points.at(-1)?.price, q.price)
          assert.equal(q.points.at(-1)?.time, q.time)
          assert.ok(
            q.points.length > 1 &&
              q.points.every((p, i, points) => p.price > 0 && (!i || p.time > points[i - 1].time)),
          )
          const days = (q.time - q.points[0].time) / 86400000
          if (feed === 'practice') {
            const years = { '1Y': 1, '5Y': 5, All: 20 }[period]
            assert.ok(period === '1W' ? days === 7 : days >= 365 * years && days <= 366 * years)
          }
          summary.push(period + ' ' + q.points.length + ' points')
        }
        return symbol + ' · ' + summary.join(', ')
      }
    }
  }
}
for (const [name, run] of Object.entries(checks)) {
  try {
    console.log(name, await run())
  } catch (error) {
    console.error(name, error.message)
    process.exitCode = 1
  }
}
