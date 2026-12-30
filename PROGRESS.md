# ApexPaper progress

[Project plan](PLAN.md) · [App guide](README.md) · [Deployment guide](docs/DEPLOY.md) · [Live app](https://apexpaper.tradepractice.workers.dev)

## Resume here

**2026-12-30 UTC · GitHub environment.** [Main](https://github.com/lmac2019/ApexPaper/actions/runs/52572619493) and the [release checks](https://github.com/lmac2019/ApexPaper/actions/runs/52663125098) passed 42 tests, 142 comparisons and 24 browser tests. The deploy job lacked access to the environment secrets and stopped before migrations. Bound only the deploy job to the ApexPaper environment. Verify the new dispatch, live bundle and migration list.

**2026-12-29 UTC · Main release.** Fast-forwarded main to the tested rebuild. The initial [main workflow](https://github.com/lmac2019/ApexPaper/actions/runs/52572216318) captured a temporary balance placeholder and reported both Cloudflare secrets missing. scripts/compare-m33.mjs now waits for a numerical balance on each client before exact comparison. Verify the new main run. GitHub needs both Actions secrets before publishing. No production changes as of this check.

**2026-12-29 UTC · GitHub release preparation.** Feature checks passed locally for 142 matching API responses, playback and restored progress, cross-account revocation and redaction, both mobile shortcuts and CAD holdings. Restored focus after a chart selection and added CAD quote retry. Build and four focused browser tests passed. [GitHub branch checks](https://github.com/lmac2019/ApexPaper/actions/runs/52571284410) passed but reported incomplete Actions secrets and automatic deploy disabled. The GitHub integration receives HTTP 403 for secret management. Cloudflare still served M33 with 0011 and 0012 pending and a D1 recovery bookmark available. See [release checks](docs/M33_COMPARISON.md). Check main CI and credentials, then dispatch the [manual release](docs/DEPLOY.md) and verify live assets and migrations.

**2026-12-29 UTC · Short selling and CAD records on rebuild/m33.** Added immediate USD Short and Cover in migration 0012, worker/index.ts, orders, profiles and the shared Trade ticket. CAD and USD now share Records. Local checks passed with 42 unit and integration tests, four targeted browser flows, build, Worker dry run, 138 M33 responses, CAD tables at both widths and separate Market short checks. The [public sample](docs/MARKET_OPEN_TEST.md) had 36 eligible quotes with delays up to 78 seconds. No production migration, deploy or account writes. Verify branch CI, then check Replay, consented history and [remaining release checks](docs/M33_COMPARISON.md). Plan for signed holdings before any deployment or rollback.

**2026-12-28 UTC · GoSmart markets and accounts on rebuild/m33.** Restored the account picker and separate market selector in src/main.tsx, Account, Cad and Analyze. US discovery and performance now follow US selection while reviews settle in CAD. Shared quantity controls include tier-aware Max. Local build, Worker dry run, 41 tests, four focused browser flows and 138 archived comparisons passed. Both widths checked the account dialog and switched tickets. [Branch CI](https://github.com/lmac2019/ApexPaper/actions/runs/52368708928) passed. Continue the [release checks](docs/M33_COMPARISON.md). Keep production unchanged.

**2026-12-28 UTC · USD Market buying power on rebuild/m33.** Added migration 0011, atomic reservations and execution checks in worker/orders.ts, wallet protection for immediate buys, and buying power in Markets, Portfolio and Analyze. Pending buys reserve at the server quote or trigger and release on resolution. Net worth still includes the cash. All 40 local tests, targeted browser flow, build, Worker dry run and 138 M33 comparisons passed. No production migration or deployment. [Branch CI](https://github.com/lmac2019/ApexPaper/actions/runs/52317605258) passed. Before rollout review legacy open buys without stored prices and the outstanding [M33 checks](docs/M33_COMPARISON.md).

**2026-12-28 UTC · CAD compatibility.** Restored the 50-fill account summary and kept complete history in the owner-only ledger. Updated worker/cad.ts, src/Cad.tsx and scripts/compare-m33.mjs. Local comparison matched 138 responses including 63 CAD fills and a second login. Both CAD browser flows, four CAD tests, type check, build and Worker dry run passed. Both frontends also matched for NVDA prices and chart point counts across seven ranges on phone and desktop with identical captured quotes. Check GitHub Actions for the latest commit and follow [remaining comparisons](docs/M33_COMPARISON.md). Keep deployment off.

**2026-12-28 UTC · Deployment paused.** [Rebuild CI](https://github.com/lmac2019/ApexPaper/actions/runs/52315240000) passed 39 unit and integration tests, 71 archived Worker comparisons and 23 browser tests. A wider navigation check then found and restored the Portfolio chart and private CAD Rankings screen in src/main.tsx, src/Cad.tsx and src/TotalChart.tsx. Expanded local comparisons passed on both widths. The opening sample found seven HTTP 503 responses in 25 requests. All five US controls were eligible after 30 seconds. See [market test](docs/MARKET_OPEN_TEST.md) and [comparison report](docs/M33_COMPARISON.md). Next verify the latest branch CI, live Canadian session, longer histories and remaining UI differences. No deployment or live account writes.

**2026-12-28 UTC · [M33 comparison](docs/M33_COMPARISON.md).** GitHub run 52313118677 passed 37 unit and 23 browser tests. Subsequent fixes restored hasCad, saved symbol and list keys, shared search, trade-to-chart periods, portfolio bar timing and gaps. scripts/compare-m33.mjs matched 71 Worker responses including simulated scheduler fills, ETF income, Replay trades and ranking privacy and selected Practice and CAD controls and balances at 360px and 1440px. Run 52314592398 passed 39 unit and 23 browser tests. Added the comparison to rebuild CI and restored the 15-second screener TTL. Next check latest Actions and remaining differences in the comparison report. Deployment blocked.

**2026-12-28 UTC · Comparing M33.** Verified live JS and CSS against recovery/m33. Fixed the Replay test selector after run 52234434108, restored VT in Practice, Canadian CDR discovery, CAD portfolio and legacy series requests, and the FX comparison. Local 37 tests, build and dry run passed. Next compare both Workers and UIs with isolated test data and check GitHub Actions. Deployment remains blocked.

**2026-12-28 UTC · M33 reconstruction, third milestone on `rebuild/m33`.** Added pinned Total for USD and CAD in src/TotalChart.tsx and src/equity.ts. Restored homepage holdings, chart links from recent trades, day changes, persistent sorted lists, batched day trends and calendar-based polling. Five focused unit tests, targeted Playwright flows and the Worker dry run passed locally. No deployment. Account navigation, Canadian discovery, settlement and FX were restored in earlier commits through 9199920.

**Next:** Compare the rebuilt UI and live M33 on mobile and desktop. Verify Canadian listing coverage, intraday history and delayed prices during market hours. Keep automatic deployment off until verified. Ten migration names and 36 schema objects matched in earlier read-only checks. See recovery/m33 for the compiled reference. Closed-market GoSmart order handling is separate follow-up work.

**2026-12-28 UTC · CI and recovery.** GitHub Actions is active on main and PRs. Local actionlint, 25 unit/integration tests, build, Worker dry run and 21 Chromium tests passed. See [activation steps](docs/DEPLOY.md). The GitHub integration cannot manage Actions secrets or variables (403). Leave automatic deployment off pending recovery. No production changes.

**2026-12-28 UTC · Git baseline.** The editable source on `main` is M24. All 25 tests and the build passed. The `recovery/m33` branch preserves compiled production files under `recovery/m33/`. Recover the newer TypeScript and migrations before deploying. No live changes.

**2026-12-28 UTC · Environment restored, source behind production.** Local M24 passed 25 tests. Git origin advertised no refs. Cloudflare reports M33 (2485e0df-0ba2-4fc1-bdb0-6c24f551a959) at 100%. Compiled Worker and web assets saved in /workspace/scratch/M33.kj0qQI, no original source maps found. No deployment. Recover M33 source before release work. The live CAD flow rejects closed orders. [RBC comparison](https://www.rbcdirectinvesting.com/gosmart-for-new-investors/gosmart-comparison/) confirms [extended hours](https://www.rbcdirectinvesting.com/trading-tools-research/pre-market-after-hours-trading.html). Verify next-session order handling separately.

**2026-12-26 UTC · M24 local prototype only.** See [GoSmart checklist](docs/GOSMART.md), src/Cad.tsx, worker/cad.ts and unapplied production migration 0010. Manual fees only. All 25 tests, build, dry run and targeted 360px account review with a fixture quote passed. RBC hosts blocked (403), network draft saved for user publication. Yahoo direct RY.TO request rate limited. Next verify GoSmart documents and live TSX quote freshness before automatic fees or release. No production changes.

**2026-12-26 UTC · M23 planned.** [Run the market-open benchmark](docs/MARKET_OPEN_TEST.md) on Dec 28 at 09:25 ET for preflight and 09:30 ET for the baseline. Calendar and mock check passed locally. One live weekend round returned closed for all five symbols without errors. No scheduled run or deployment. Google restricts reuse, Investopedia returned 402 and provider docs were blocked. Streaming comparison depends on verified access and rights.

**Last updated 2026-12-26 UTC.** M1–M22 deployed. Pending orders now show the next scheduled open. See src/marketCalendar.ts and src/Orders.tsx. Ranking history shows realized sell results only with separate profile consent. See worker/profiles.ts and src/Rankings.tsx. US rates are live under Market → Analyze → Bonds. Rate simulator moved to My account → Advanced. See src/Rates.tsx, worker/rates.ts and worker/facts.ts. Market bond analysis and virtual ETF payouts are live. See income.ts, worker/funds.ts, src/Funds.tsx and migration 0008. M14 tooltips now sit by the dot. M16 and M17 extend short histories and scroll beyond the active snapshot. Recent trades show price movement since each fill. See [the scope](PLAN.md). M10 requires explicit new consent for total Market value. M11 preserves 15s polling across charts. No approved alternative streaming feed verified.

**Next check** — Reconcile the first eligible virtual ETF payment after a post-launch ex-date plus seven days. Actual pay dates unavailable. Only local D1 settlement has been verified. Watch for intermittent rapid-scroll stalls in Analyze. Two final 360px runs reached 200 unique rows on both pages after earlier timeouts. Google Finance quote page loaded. Google’s redistribution terms require consent. Investopedia Simulator returned HTTP 402 with a publisher access notice before sign-in. The M5 scheduled opening fill below remains unverified live.

**Workspace** — work in `/workspace/ApexPaper`. At this checkpoint the local `work` branch had no commits and the app files were untracked. The working tree contains the current source. Run `git status --short --branch` before editing and preserve local files. Do not assume a fresh clone or an older ZIP contains this work.

## Last verified production state

| Item | Observed on 2026-12-26 UTC |
| --- | --- |
| Cloudflare | Worker `apexpaper`, version `d249ea6e-6a36-43a2-944d-574c1d365ecb`, 100% of traffic |
| D1 | Existing `DB` binding for `apexpaper`. Migrations 0001 through [0009_sell_results.sql](migrations/0009_sell_results.sql) applied |
| Accounts | Better Auth email and password. No email verification or recovery. GitHub OAuth is optional and inactive. Monitoring requires an explicit grant. |
| Scheduler | Cloudflare confirmed registration of `* 13-20 * * MON-FRI` in UTC. The Worker checks New York trading hours and provider session times. |

## Open verification

**M5 · Live opening fill** remains unobserved. A registered schedule confirms configuration only.

- [ ] In an isolated test account, record starting cash, holdings and history. Outside regular hours, confirm one small **Next market open** order for an eligible US stock. Close the browser.
- [ ] After the next regular open, inspect the scheduler run and order's last check. Verify the fill used a regular-session quote at or after order creation, no more than two minutes old when processed.
- [ ] Confirm one fill, one cash change and the corresponding share change. Check the chart marker and History after another scheduler cycle to rule out a duplicate.
- [ ] Record the date, result and any delay here. If still pending, check quote freshness, session status, scheduler logs and backlog before diagnosing a failure. Keep test activity separate from personal accounts.

## Delivery and evidence

| Milestone | Delivered | Evidence from the latest release |
| --- | --- | --- |
| M1 | Authentication, private D1 accounts, free hosting, owner activity view | Live test account created and removed. Local browser tests covered account isolation and monitoring grants. |
| M2 | Volume rankings, search, watchlist, polling, comparisons, dark mode and repaired Practice ranges | Hosted checks passed for NVDA, Apple search, rankings and 1W/1Y charts for SpaceX (SPCX) and Anthropic (ANT) in both feeds. Browser tests covered mobile layout and comparisons. |
| M3 | Immediate paper trades, trade markers, portfolio returns and history | Browser tests covered persistence, ownership, duplicate requests, funds, shares and feed isolation. |
| M4 | Historical replay, saved sessions and benchmark returns | Automated checks covered aligned historical closes, pausing, saving, resuming and account boundaries. |
| M5 | Queue, price and percentage rules, scheduled processing, cancellation and order history | On the live site, a queued buy and two buy rules survived reload. Mobile cancellation moved all three to History with no fills. Local D1 tests simulated opening buys and sells, gaps, stale data, cancellations, rejection and concurrent checks. |
| M6 | Scrolling rankings, index ETF shortcuts and Analyze with day, week and year returns, filters, sorting, watchlist, charts and direct buy review | Local browser checks covered scrolling without duplicates, returning to the same row, sorting, history outages and retry, and a reviewed two-share Practice buy on a 360px screen. Unit tests covered volume, date alignment, missing history and simulated charts. |
| M7 | Profile name, Simplified Chinese, Advanced History and Replay and opt-in rankings | Browser tests exercised registration, name and language persistence, opt-in, expansion and revocation. D1 tests covered disclosure limits. |
| M8 | Pending markers and Analyze sell, cancel and bond ETFs | Mobile test bought and sold BND. Mocked phone test showed green/red dotted lines and cancelled one of two orders. |
| M9 | Extended charts, 30D/1Y trends and Portfolio tickets | Touch checks on both ranges, trend switch and 12 bond funds. Buy/Sell opened correct ticket sides. Holdings fit 320, 360 and 768px. |
| M10 | Explicit consent for public total Market equity | Isolated D1 tested marked value, legacy consent exclusion, missing quotes and revocation during price lookup. |
| M11 | Persisted automatic chart refresh | Local clock test verifies on/off, selection and reload. The live mobile check changed NVDA to SPY, reloaded and observed a further successful quote check about 16 seconds later during closure. |
| M12 | Optional Market fill history in Rankings | Local D1 tested restricted fields, Practice exclusion and immediate link revocation. Mobile checks covered opt-in and Chinese UI. Direct history toggle passed a Chinese browser retest. Live board loaded and a mocked profile on the hosted UI verified paging at 360px. Production unknown link returned an empty page with no-store. |
| M13 | Compressed 1W and 1M market session gaps | Live Chromium at 360px verified touch and arrow inspection on NVDA. The largest horizontal steps were 2.2px for 119 weekly points and 1.8px for 141 monthly points on a 248px plot. |
| M14 | On-demand trade labels | Desktop browser tests verified hover, mouse leave, keyboard focus and Escape. Touch checks verified overlapping buys and sells with one tooltip and grouped prices. |
| M15 | Recent trades Buy/Sell and Since fill | Checked both ticket sides and disabled Sell for closed holdings. Hosted UI with mocked account and quotes verified both ticket sides and marker taps after retrying a load timeout. Mobile fixtures showed −5%, +10% and −12% for three different fills and fit a 320px viewport. |
| M16 | All available returns and trend lines for newer listings | Live Analyze showed 136 points for SPCX, 25 for ANT and a full year for AAPL. Hosted touch tests with sample trades verified M14 tooltips above and below corner markers. |
| M17 | On-demand batches, retry and deduplication in Markets and Analyze | Hosted API returned 920 stocks and 2,474 funds across the first 180 plus ten batches. Tests covered duplicate and retry handling, final page and mobile scrolling. Reserved space for asynchronous trend lines. |

**M22 verified 2026-12-26 UTC.** Calendar unit test covered 13 dates, the targeted Market ticket browser test passed, and the build and dry run passed. Verified the active Worker and hosted 360px Markets and Portfolio layouts with a mock pending order. Both showed Mon, Dec 28, 2026 at 9:30 AM ET. No migration or execution logic changed. Check for exceptional exchange closures separately.

**M21 verified 2026-12-26 UTC.** Applied migration 0009 after checking the recovery bookmark. Confirmed active Worker version and unknown history key returning an empty page. Hosted 360px Chromium used mock fills for positive, negative and flat results. No account visibility was changed. All 22 unit tests passed, including isolated D1 partial sales, re-entry, paging and revocation. Both targeted browser tests and the build and dry run passed. Next check a voluntarily shared real Market sale when available. Consider storing realized results if larger histories make replay costly.

**M20 verified 2026-12-26 UTC.** Two rates unit tests and two funds browser tests passed, including Advanced, a 320px layout fix and comparisons. Build and dry run passed. Rechecked unit tests after issuer parser update. Hosted 360px Chromium showed five rates and the BND comparison. Treasury and NY Fed each provided 260 observations per series. The issuer endpoint returned dated SEC yields for nine iShares funds and YTM for eight. Duration and risk remain illustrative. Use issuer links for credit quality and Vanguard data. No migration needed. Next check issuer duration disclosures when accessible. Direct local provider requests returned 403, production requests worked.

**M18–M19 verified 2026-12-26 UTC.** Applied 0008 after checking the D1 recovery bookmark. Verified the active Worker version and cron registration. Hosted 360px Chromium showed all 12 bond cards, four BND chart modes and 12 monthly bars without overflow. Live API returned 501 daily points and distributions for each of the 12 bond funds plus SPY and QQQ. Local 320px tests verified controls and isolated account settings. Local D1 covered eligibility, retry safety, stale quotes, sale after ex-date, cash and whole-share reinvestment. No production trades or payouts were created for testing. Risk and duration are illustrative. Yahoo supplies ex-dates. The simulated seven-day delay is independent of issuer payment calendars.

**M6 hosted verification.** An initial full-list year sort uncovered a stale listing from a previous session. Rankings now use only the latest reported regular session. The final deployed page showed weekly returns for all 305 symbols and year returns for 291. The remaining 14 displayed a dash. The 390px touch test confirmed the complete order, no duplicate symbols, no history errors, the closed-market Buy ticket, chart and Back navigation. Widths from 320 to 1,366 pixels fit without horizontal overflow. Production testing was read-only. No new D1 migration was needed.

**M9–M11 hosted verification.** Read-only Chromium tests at 360px checked NVDA 5Y and All, touch details, annual and monthly trends, all 12 bond ETFs and the rankings page. Market history checks retrieved Apple back to 1980, NVIDIA to 1999, S&P 500 to 1927, Nasdaq Composite to 1971 and XEQT to 2019. The reference sites did not load. No alternate data provider was added.

### Last release checks

| Command from the project root | Last result |
| --- | --- |
| `npm test` | 22 passed including public sell results and opt-out, including simulated sessions and isolated D1 settlement. Use `XDG_CONFIG_HOME="$PWD/.wrangler/config"` if the home directory is read-only. |
| `npm run test:e2e` | 17 existing tests passed. Both funds.spec.ts tests passed on the final build after addressing checkbox feedback. |
| `npm run check:deploy` | TypeScript, frontend build and Worker dry run passed |
| `npm run check:market -- https://apexpaper.tradepractice.workers.dev --ranges --analyze` | Passed in both feeds, including SpaceX and Anthropic 1W, 1Y, 5Y and All after fixing provider search results that returned only a leveraged ETF for Anthropic |

## Where to resume work

- **UI** — [React dashboard](src/main.tsx), [charts](src/Chart.tsx), [ticket](src/Trade.tsx), [order controls](src/Orders.tsx) and [replay](src/Replay.tsx).
- **Discovery** — [Most active](src/List.tsx), [Analyze](src/Analyze.tsx) and [shared list controls](src/discovery.tsx). Scroll reveals another 20 rows and requests additional Market batches from /api/discover at the end of loaded data. Historical requests use batches of up to 20 symbols for each session date.
- **Backend** — [Hono routes and scheduled entry point](worker/index.ts), [auth](worker/auth.ts), [market provider](worker/market.ts), [scheduler](worker/orders.ts), [trigger math](shared.ts) and [replay API](worker/replay.ts).
- **Limits** — the scheduler checks up to 20 pending orders per invocation, least recently checked first. Larger queues can take longer than a minute. The selected chart's 15-second refresh does not change order timing.
- **Operations** — use Node.js 24 and `npm run dev` for local work. [Wrangler configuration](wrangler.jsonc) points to the existing production database for remote operations. `npm run deploy` applies remote migrations and publishes. See [deployment instructions](docs/DEPLOY.md) before a release.
