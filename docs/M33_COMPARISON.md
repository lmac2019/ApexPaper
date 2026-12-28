# M33 comparison before release

**Deployment is on hold.** The comparison covers specific behaviors. It does not certify complete equivalence.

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

- 56 responses matched, including signed-out access, Practice periods, legacy history requests, isolation, replay list, profile validation, rankings with no public profiles, reinvestment, queue and conditional order creation and cancellation, GoSmart opening, duplicate and stale reviews, USD conversion, CAD settlement, partial sale and rejection while closed.
- At 360px and 1440px, Practice and CAD matched for the header search, stock and Total range options, sorting choices and displayed balance. Neither page overflowed horizontally. The check reads the rendered controls. It does not compare every pixel or exercise every navigation path.
- Remaining differences include the account switcher layout, GoSmart ticket and holdings presentation and the placement of the FX calculator. The rebuilt client reads an expanded CAD ledger while archived clients can still request the portfolio endpoint. Compare long account histories and private data boundaries before release.
- Still verify market-open quote freshness, the Canadian listing directory, FX holidays, benchmark values over multiple sessions, scheduler fills, dividend credits, Replay playback and consented public history on both versions. Use disposable local accounts for all write paths. Check production metadata and the current version again before considering deployment.
