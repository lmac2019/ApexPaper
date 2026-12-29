# M33 comparison before release

The release review checks features, data and account behavior. See [progress](../PROGRESS.md) for deployment status.

The reference is commit `06a15abd7c23d12d47d361dac586932635a32d1c` on `recovery/m33`. The saved Worker came from Cloudflare version `2485e0df-0ba2-4fc1-bdb0-6c24f551a959`. On 2026-12-28 the live JavaScript and CSS matched the saved files byte for byte.

## Reproduce locally

Use Node 24, the locked dependencies and Chromium. Fetch the reference branch if its commit is missing. Set CHROMIUM_PATH to a system Chromium executable if Playwright's bundled browser is unavailable.

```sh
git fetch origin recovery/m33
npm ci
npm run build
node scripts/local.mjs deploy --dry-run --outdir .wrangler/compare
node scripts/compare-m33.mjs --browser
```

The comparison runs two Miniflare instances with separate disposable D1 databases and generated login credentials. It uses fixed quote and exchange rate fixtures, the same clock and matching order IDs. Browser requests stay local. No live accounts, trades or configurations are changed.

## Evidence and remaining checks

- 142 responses matched, including signed-out access, Practice periods, legacy history requests, isolation, Replay buys, sales and cursor boundaries, profile validation, public history consent and revocation, reinvestment, queue and conditional order creation and cancellation, GoSmart opening, duplicate and stale reviews, USD conversion, CAD settlement, partial sale and rejection while closed. Two simulated scheduler runs verified one queue fill and one ETF distribution with whole-share reinvestment.
- At 360px and 1440px, Practice and CAD matched for the header search, stock and Total range options, sorting choices and displayed balance. Both versions also showed the Portfolio chart and Sell actions, and showed the CAD privacy notice instead of public rankings in GoSmart. Neither page overflowed horizontally. The check reads the rendered controls. It does not compare every pixel or exercise every navigation path.
- The browser comparison opens Trading accounts, checks both US Market and RBC GoSmart, then switches from Total to US and Canadian tickets at 360 and 1440 pixels. The rebuild also offers a direct Practice shortcut in that dialog. The GoSmart market selector previously changed only search. It now changes the chart, active list, discovery pages, Analyze performance and bond filters together. Local browser tests cover the USD quote and CAD order review from Analyze.
- At both widths, matching CAD fixture tables now cover all three recent trades including price changes, fees and settlement, plus share counts, average cost, current price, value and open P&L for the two holdings. Remaining differences include ticket presentation, the FX calculator location and additional realized results in private CAD history. The rebuilt client reads an expanded CAD ledger while archived clients can still request the portfolio endpoint. The 63-fill test confirmed matching full portfolios, a 50-fill summary and identical balances and fees. A second login saw empty portfolios and could not read the first user’s replay.
- A separate read-only browser check served the same captured NVDA responses to both versions. At both widths, the selected period, price and chart point count matched for 1D, 1W, 1M, 3M, 1Y, 5Y and All. [Opening sample](MARKET_OPEN_TEST.md) results show delays and transient failures.
- Both clients opened a saved Replay, advanced one session, played at 5×, paused and restored the saved cursor at each width. A second authenticated user could read consented trades without quantities or private results, then lost access when the owner withdrew consent.
- On 2026-12-29, Cloudflare still served the archived Worker version. The production D1 migration list showed only 0011 and 0012 pending, a recovery bookmark was available and no pending buy lacked a reservation price. Public GETs returned 107 stocks for Canadian directory page 100, ANTH.TO for Anthropic, 23 distribution events for BND and month series for SPY, QQQ, VT, VFV.TO, ZNQ.TO, XEQT.TO and AAPL. The live quote sample is recorded in [market checks](MARKET_OPEN_TEST.md).
- Live scheduler timing, provider reliability and new-session FX observations remain operational checks. Simulated scheduler tests use isolated databases. Live trading accounts were never used for test writes.

## Intentional change after M33

Pending Market buys now reserve buying power. The original Worker allowed multiple orders to use the same cash. The 142 baseline responses cover shared behavior. The new reservation tests in tests/orders.test.ts and tests/app.spec.ts cover this change separately. Migration 0011 is required for release. It backfills pending buys with a known target or observed price. Legacy next-open buys without either price keep their execution-time affordability check and have no advance reservation. Review any such orders before rollout.

Short and cover orders are intentional additions to USD Market and Practice in migration 0012. Baseline comparisons use ordinary long trades. Separate tests exercise the new trading paths, collateral and rankings. Before rollout, verify the deployment and rollback plan accounts for signed holdings and outstanding shorts. The old Worker cannot value those accounts.
