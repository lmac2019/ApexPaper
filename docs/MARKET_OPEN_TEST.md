# M23 · Market-open quote test

**Monday, December 28, 2026 · Start at 9:25 a.m. Eastern (14:25 UTC).** The scheduled US equity open is 9:30 a.m. Eastern. If missed, use the next regular session and check the [exchange calendar](https://www.nyse.com/markets/hours-calendars) for exceptions. This is a manual runbook. No job has been scheduled.

**Decision** — Can the current 15-second chart refresh show recent trades reliably, and would a permitted stream improve it? Test public Market quotes only. Leave orders, balances, the scheduler and production configuration untouched.

## Session checklist

| Eastern time | Action | Evidence |
| --- | --- | --- |
| 9:25–9:29 | Check the clock, run the command below with ROUNDS=1, open [ApexPaper](https://apexpaper.tradepractice.workers.dev) in Market mode and select SPY, 1D, 15s. | Record pre-open state separately. The prior close should be ineligible. |
| 9:30–9:40 | Run the full command at the bell. Keep the chart visible. Switch to NVDA after two minutes and then back. | Record first eligible arrival per symbol and whether polling follows the selected symbol. Check for old-symbol flashes. |
| 12:00–12:10 | Repeat the command. On mobile, background the page for 30 seconds and return. | Check refresh recovery and distinguish the last check from the last trade. |
| 15:50–16:00 | Repeat before the close. At 16:01 run one separate round. | Confirm closed quotes are ineligible. Adjust for early closes. |

Prioritize the opening run if time is short. SPY, QQQ, AAPL and NVDA are liquid controls. Use a lower-volume ETF as a contrast. Confirm the example MINT is supported and lower volume that day or replace it before the full run. Keep the same symbols across windows.

## Read-only baseline

Run in Bash with Node 24. Each full window makes 200 public GET requests over ten minutes. No login or API key is needed. The command prints aggregate measurements only. Stop on rate limiting and record the partial run. Keep pre-open and post-close samples out of regular-session statistics.

```bash
ROUNDS=40 NODE_USE_ENV_PROXY=1 NODE_USE_SYSTEM_CA=1 node --input-type=module <<'NODE'
import { setTimeout as sleep } from 'node:timers/promises'
const start = Date.now()
const rows = ['SPY','QQQ','AAPL','NVDA','MINT'].map(symbol =>
  ({symbol, age:[], rtt:[], states:{}, repeats:0, errors:0, regressions:0}))
let limited = false
for (let i=0; i<Number(process.env.ROUNDS) && !limited; i++) {
  await sleep(Math.max(0, start + i*15000 - Date.now()))
  await Promise.all(rows.map(async r => {
    const t = Date.now()
    try {
      const res = await fetch('https://apexpaper.tradepractice.workers.dev/api/quote?feed=market&period=1D&symbol='+r.symbol,
        {signal:AbortSignal.timeout(9000), redirect:'error'})
      if (res.status === 429) limited = true
      if (!res.ok) throw Error('HTTP '+res.status)
      const q = await res.json(), now = Date.now()
      if (q.symbol !== r.symbol || !Number.isFinite(q.time) || q.time <= 0 || !q.marketState) throw Error('invalid quote')
      r.rtt.push(now-t)
      r.states[q.marketState] = (r.states[q.marketState] || 0)+1
      if (q.time === r.last) r.repeats++
      if (q.time < r.last) r.regressions++
      r.last = q.time
      if (q.eligible && !r.first) r.first = new Date(now).toISOString()
      if (['open','stale'].includes(q.marketState)) r.age.push((now-q.time)/1000)
    } catch (e) { r.errors++; r.lastError = e.message }
  }))
  if (rows.every(r => r.errors === i+1)) break
}
const pct = (a,p) => a.toSorted((x,y)=>x-y)[Math.ceil(a.length*p)-1] ?? null
console.log({startUTC:new Date(start).toISOString(),limited})
for (const {age,rtt,last,...rest} of rows) console.log({...rest, samples:age.length,
  medianAgeSec:pct(age,.5), p95AgeSec:pct(age,.95), p95RequestMs:pct(rtt,.95)})
NODE
```

Age measures time from the reported trade to receipt, including cache and transport. Request time measures the HTTP round trip including parsing. Neither measures screen rendering. A repeated timestamp can mean a quiet market. Investigate clock skew, older timestamps, missing samples and stale quotes individually. A delayed first eligible observation includes up to one polling interval of sampling uncertainty.

## Optional streaming comparison

1. Check [Alpaca IEX](https://docs.alpaca.markets/docs/about-market-data-api) first, then [Finnhub](https://finnhub.io/pricing). Record ongoing free access, card requirements, venue coverage, quotas and rights for personal testing, shared display, storage and simulated execution separately. These are unverified. If access is unavailable, finish the baseline and mark streaming untested.
2. With authorized access, compare the same symbols simultaneously. Sample the latest stream trade at each polling instant, including intervals without updates. Record venue and timestamp precision. Different venues may report different trades. Keep personal feeds private.
3. For a future instrumented pilot, measure server receipt to screen paint separately using synchronized clocks. Verify reconnect, late-event rejection, visible fallback and subscription cleanup. Never use these test events to fill orders.

## Results and decision

Weekend preflight on December 26, 2026 succeeded. All five hosted quotes returned closed with zero request errors. On December 28 the deployed API was sampled at 14:26 UTC and every 15 seconds from 14:30:00 through 14:31:00 UTC. This was a one-minute read-only opening check, using curl and the five symbols above. All five were closed and ineligible before the bell. Of 25 opening requests, seven returned HTTP 503, two SPY quotes were stale and ineligible, and 16 were eligible. NVDA was first eligible at 14:30:15 and all five were eligible by 14:30:30. At 14:31:00 the reported trade ages were SPY 35.21s, QQQ 53.31s, AAPL 58.17s, NVDA 51.19s and MINT 40.17s. Treat polling as delayed. A separate direct Yahoo request returned HTTP 429. That does not establish why the Worker returned 503. No trading or configuration changes were made.

The full ten-minute window, browser switching, midday and close samples and stream comparison remain open.

Copy one row per symbol, window and provider. Use UTC timestamps and record missing data as unavailable.

| Window / symbol / feed | First eligible UTC | Samples / errors | Age median / p95 (s) | HTTP p95 (ms) | Repeats / regressions | States and UI observations |
| --- | --- | --- | --- | --- | --- | --- |
| Full opening run pending | — | — | — | — | — | — |

- **Investigate first** if any closed or stale quote is eligible, the chart displays the wrong symbol, timestamps regress, or all requests fail. Check the provider timestamp and Worker cache before changing refresh frequency.
- **Consider a pilot** only if a candidate consistently lowers p95 trade age for liquid controls, meets ongoing free and no-card constraints, and permits the intended use. Target p95 below two seconds from server receipt to display in the pilot. Keep the current execution path separate.
- **Otherwise** document the limitation and retain permitted polling. Record the measured results, open questions and next check in PROGRESS.md. A single session is preliminary evidence.

## Regular session sample on 2026-12-29

From 16:19:55 to 16:22:40 UTC, 12 rounds at 15-second intervals read RY.TO and AAPL from the live CAD quote route and NVDA from USD Market. All 36 responses were eligible. The maximum reported quote ages were 78 seconds for RY.TO, 22 seconds for AAPL and 25 seconds for NVDA. Each symbol changed price eight times between samples. AAPL returned the December 24 FX observation. Polling frequency does not guarantee quote freshness. This short sample leaves opening, closing, holiday and extended reliability checks outstanding. No orders were submitted.
