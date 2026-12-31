# ApexPaper project plan

[Progress and next steps](PROGRESS.md) · [App guide](README.md) · [Deployment](docs/DEPLOY.md) · [Original design](design/README.md)

## Goal

Give a small group a place to practice trading with virtual USD. A user should be able to find a stock, decide when to trade, leave the app and later see what happened to their orders and returns. All fills stay inside ApexPaper. There is no broker connection or real money.

## Product decisions

- **Hosting.** Keep the app on an ongoing free plan that requires no credit card and no personal computer running at home. Use Cloudflare Workers Free, D1 and the [existing public address](https://apexpaper.tradepractice.workers.dev). Keep personal identifiers out of the domain. Track actual usage against free quotas.
- **Market data.** Start here by default. Use real quotes for supported US-listed USD stocks and ETFs. Yahoo Finance is an unofficial source. Polling is acceptable. Show quote times and availability because data can be delayed. Never fill a Market order with generated prices.
- **Practice.** Keep the original simulated feed available for experimenting at any hour, including during provider outages. Preserve existing accounts and histories.
- **Replay.** Let users trade through past daily closes and compare performance with the S&P 500. Save each exercise independently so they can pause and resume.
- **Accounts.** Start Market, Practice and each Replay with separate $100,000 virtual balances. Share the signed-in user's watchlist between Market and Practice. Keep portfolios and histories private. Restrict aggregate site activity to accounts with a monitoring grant.

## Milestones and acceptance criteria

Use these IDs in [the progress log](PROGRESS.md). Keep completion status and test results there.

| ID | Milestone | How to tell it works |
| --- | --- | --- |
| M1 | Accounts and hosting | A user can sign in on the hosted app, return later and see their own saved data. An authorized monitor can count browsers, loads, active accounts and paper fills. |
| M2 | Discover and compare | Rank active stocks by volume, search by name or symbol, star favorites and turn on 15-second refresh for the selected stock. Weekly and yearly charts show the available dates. Users can compare XEQT, S&P 500 and Nasdaq Composite on desktop and mobile in both themes. |
| M3 | Trade and review | Review and confirm whole-share buys and sells. Show vertical green buy and red sell markers at fill time. History preserves individual fills. Portfolio shows dollar and percentage returns. |
| M4 | Historical replay | Choose a symbol and past date, play or step through sessions, trade at the displayed close, resume a saved run and compare returns without changing other balances. |
| M5 | Queued and automatic orders | Confirm, inspect and cancel pending Market orders. The server can fill a qualifying order once while the browser is closed. History shows the final outcome. |
| M6 | Browse and analyze | Most active starts with SPY and QQQ, then reveals more stocks and ETFs in descending share volume as the user scrolls. Analyze compares daily, weekly and yearly returns across a full page on phones and desktop. Users can open a chart or review and confirm a paper buy in place. |
| M7 | Profiles and rankings | Save a name, English or Simplified Chinese, and an explicit public ranking preference. Keep History and Replay under Advanced. Compare public Market accounts by total return. Expand a name to inspect current tickers and active rules. |
| M8 | Pending orders and discovery | Show dotted buy and sell lines for pending orders. In Analyze, keep Buy beside Cancel for pending orders without holdings while buying power is positive. Show Cancel alone when buying power runs out. Place Cancel beside Sell for holdings and preview shares and amounts on hover or focus. Keep cancellation per order. Browse tradable bond ETFs alongside stocks and other funds. |
| M9 | Chart and portfolio usability | Add 5Y and All, show direction, a reference line and point details on touch. Switch Analyze trends between 30 days and one year. Open Buy or Sell directly from a holding. |
| M10 | Public net worth | Show total virtual Market equity with each rank after explicit consent. Require a new opt-in from users who joined under the earlier privacy notice. |
| M11 | Automatic chart updates | Remember the 15-second setting in the browser across symbol changes, navigation and reloads. Poll the current chart and its benchmarks while visible. Show the last check independently from the source timestamp. |
| M12 | Public trade history | With separate consent, use View trade history below a ranked name to page through completed Market trades. An opt-out invalidates old history links. |
| M13 | Session charts | Compress non-trading gaps on Market 1W and 1M. Align date labels, comparisons, trades, touch and keyboard inspection. |
| M14 | Trade markers | Keep vertical green and red lines visible. Anchor a single tooltip to the trade dot, flipping below near the top edge, on hover, keyboard focus or tap, with grouped fills summarized. |
| M15 | Recent trades | Open Buy or Sell review for the row’s symbol. Disable Sell for closed positions. Show the current price change from each individual buy or sell fill, including closed positions. |
| M16 | New listings in Analyze | When a full year is unavailable, show the change and sparkline from the first available close. Label both as All. Keep missing histories blank. |
| M17 | Scroll beyond Most active | Continue fetching Market stock and ETF pages on scroll in both Markets and Analyze. Preserve the first list, rank each new batch by volume, remove duplicates, limit results to the current snapshot session and stop at the last page. Failed requests offer retry. |
| M18 | Bond and ETF analysis | Market Bonds compares 12 funds by type, trailing yield, duration, risk and total return. Model rate shocks and projected income. US ETF charts offer total return, price, yield and monthly distributions. |
| M19 | Virtual ETF income | Credit eligible Market accounts exactly once per ETF ex-date using reported distributions and simulated timing. Permit optional whole-share reinvestment. Include income in cash and marked equity. Keep Practice and Replay separate. |

## M20 · Published rates and advanced simulation

Show observed daily Treasury and effective federal funds rates, dated trends, the 10Y–2Y spread, an optional bond chart comparison and estimated impact of observed rate changes. Keep hypothetical shifts under My account → Advanced only. Link to issuer information and distinguish dated metrics from model inputs.

## M21 · Realized gains and losses

For ranking profiles that separately enable sell results, display realized dollars and percentages on every completed Market sell, including older fills. Allocate the weighted average cost of shares sold with settlement rounding. Reconstruct positions across pages and reset after a full exit. Existing history sharing defaults to no sell results.

## M7, M10, M12 and M21 privacy rules

Keep profiles private by default. The public response includes only rank, approved display name, total virtual Market equity, current Market symbols and active Market buy or sell conditions. With explicit history consent, include a random revocable link to Market fills with symbol, side, price and time. Only additional consent allows realized sell results. Omit account and order identifiers, separate cash amounts, share counts, cost basis and personal details. Practice and Replay are excluded. Compute total return on the server using the same starting balance and current prices. Leave incomplete valuations unranked. An opt-out removes the profile from subsequent public responses.

## M6 discovery rules

- Identify SPY and QQQ as funds tracking the S&P 500 and Nasdaq-100. Keep these shortcuts separate from the volume ranking. Count each symbol once, stop at the end of the available data and keep search available for other symbols.
- Compare share volume only for the latest reported regular session in Market data. Compute returns from regular-session prices and historical closes. Mark insufficient history as unavailable except for the labeled All fallback in M16. Keep Practice calculations on the same simulated path as the charts.
- Use batched, cached history requests as users browse. Use the existing order ticket with a separate quote, account checks and confirmation for all buys from Analyze.

## M22 · Next scheduled open

Show the next US equity opening date at 9:30 AM Eastern in Pending orders and closed-market tickets. Account for standard holidays, weekends and daylight saving. Keep scheduling information separate from fill eligibility.

## M5 execution rules

| Order | Example | When it qualifies |
| --- | --- | --- |
| Next market open | Queue a buy or sell after hours | First eligible quote observed during a subsequent regular session |
| Target price | Sell at $150 or buy at $100 | Price is at or above $150 for this sell, or at or below $100 for this buy |
| Percentage change | Sell after a 5% rise or buy after a 10% drop | From a $100 reference, at or above $105 for this sell, or at or below $90 for this buy |

Either side can use either direction. Freeze the selected last price or average cost at review. Each rule is independent and runs once. Check funds and shares on creation and again at execution. Pending Market buys reserve cash immediately at the last server quote for next-open orders or at the trigger price for automatic orders. A $50,000 reservation leaves $50,000 of a $100,000 balance available to other buys. Protect the other holds during settlement, release on cancellation or rejection, and include reserved cash in equity. Sells do not reserve shares. Reject the whole order if funds or shares are insufficient at execution.

Use the observed eligible quote as the fill price. A check roughly once a minute can miss a brief crossing or produce a different price from the opening print. A stale or missing quote leaves the order pending. Cancellation, retries and concurrent checks must never produce duplicate fills.

## Validation and follow-up

1. Verify identity isolation, balances, quote eligibility, order state transitions and replay boundaries using local D1 and repeatable test quotes. Cover the main user flows on desktop and mobile.
2. Check the production feed and scheduler separately. For M5, record a live opening fill only after observing it and reconciling its effect on the test portfolio. See the [verification checklist](PROGRESS.md#open-verification).
3. For continued small-group use, monitor Worker CPU, requests, D1 usage and quote availability. Before expanding access, review data display rights, authentication recovery and public endpoint rate limits. These are considerations for wider use.

## M23 · Real-time US prices (proposal only)

[Market-open test plan and read-only benchmark](docs/MARKET_OPEN_TEST.md)

Keep ongoing free, no-card hosting and data as constraints. No feed change approved. [Google Finance](https://www.google.com/googlefinance/disclaimer/) describes partial real-time US coverage and restricts redistribution. Do not relay its pages or Simulator data.

1. Measure existing Yahoo source age separately from fetch time and screen refresh during the open, midday and close for SPY, QQQ, AAPL, NVDA and a thinly traded ETF. Compare median and 95th percentile ages, failures and unchanged timestamps. A quiet market can produce old last trades even with fast delivery.
2. Check [Alpaca Basic / IEX](https://docs.alpaca.markets/docs/about-market-data-api) first and [Finnhub](https://finnhub.io/pricing) second. Verify ongoing price, card requirements, symbol and connection limits, exchange coverage, rights to display to multiple users, caching and automated simulated execution separately. Review current Yahoo permissions too. If personal use only, restrict testing to an entitled individual. No shared stream without permission.
3. Pilot a read-only WebSocket for the selected symbol. Keep credentials server-side. Test a shared Cloudflare Durable Object only if permitted and within free duration and message quotas. Keep history separate. Display source, venue, trade time and connection state in both languages. Drop late events, switch subscriptions on symbol change, reconnect with backoff and label polling fallback. Test 360px, background tabs and disconnects. Target p95 under two seconds from server receipt to display for active subscriptions. Report source age separately.
4. Keep the minute scheduler and current fill path unchanged during pilot. Before switching, shadow compare fill decisions, test session boundaries, stale data, duplicates and conflicting prices, and require consistent authorized pricing for tickets, fills and triggers. Keep server validation. Never execute from client ticks. If rights or budget fail, retain permitted polling and show its limitations.

## M24 · Optional RBC GoSmart CAD paper account

One additional private account per login with C$100,000 starting cash. Preserve existing USD balances, rankings and orders. Use CAD TSX quotes and record direct costs for each buy and sell. See [fee verification and release checks](docs/GOSMART.md). Manual fees are a prototype only. Verify RBC terms before automatic pricing.

## Continuous delivery

Run tests, build, Wrangler validation and browser checks on main pushes and pull requests. Deploy successful main pushes automatically once the editable M33 source and database migrations have been verified. See [deployment setup](docs/DEPLOY.md).

## Rebuild M33 in source

Use the archived Worker and frontend as references and preserve production data. The user chose reconstruction over further VM recovery. Work on a separate branch and push tested milestones.

1. Restore the CAD ledger, automatic estimated FX fees, Canadian and US listings, independent favorites, account controls and chart comparisons. Keep account creation and switching in My account. Remove the standalone shortcut. Verify production schema with metadata only.
2. Carry the selected account through Markets, Analyze, portfolio and history. Restore Canadian discovery, accurate position basis and daily changes, and order actions.
3. Restore the pinned Total chart with cash and holdings history, trade lines and benchmarks. Restore home positions, configurable lists and persistent preferences. Check polling and list stability.
4. Compare against M33 and run CI before enabling deployment. Address extended sessions and queued GoSmart orders separately after checking broker rules.

### M33 deployment gate

Before deployment, compare the rebuilt app against the deployed version on phone and desktop. Check the API contracts, account switching, market data, chart behavior, fees, order execution, rankings and privacy. Exercise writes against disposable local databases only. Check feature behavior rather than pixel alignment. Release through GitHub Actions after functional checks pass. Record intentional changes separately.

### Paper short selling

Add immediate Short and Cover to USD Market and Practice. Keep GoSmart and Replay long-only. Simulate fully collateralized entry with locked proceeds and matching cash. Honor outstanding buy reservations. Support partial covers, protect against duplicate fills, allow a loss beyond collateral, and reflect signed positions in equity, charts and consented rankings. Keep short-specific checks separate from archived M33 comparisons. See [execution assumptions](README.md#paper-short-selling).

### Portfolio controls and account resets

Use the same page hierarchy, summary, charts, holdings and trading controls for USD and GoSmart, retaining CAD venue selection and fees. Support sorting and per-position daily returns. Review selected long positions before placing full sales through the existing account-specific order paths. Show independent outcomes and prevent duplicate pending sells. Require explicit confirmation to reset only the authenticated user's selected account. Preserve identity, watchlists and other accounts. See [portfolio behavior](README.md#portfolio-and-account-resets).

### US Market hedging

Allow concurrent long and short positions for a symbol in US Market by default. Keep Practice one direction per symbol and GoSmart and Replay long-only. Separate trade controls, daily changes, average costs and public realized results by direction. Sum signed exposure for net worth and total returns. Queued and conditional orders and batch sales manage longs only. Preserve collateral and outstanding reservations. Verify migration 0013 using disposable accounts.
