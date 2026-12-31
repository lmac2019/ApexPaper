# ApexPaper

> The editable M33 rebuild includes [GoSmart](docs/GOSMART.md), buying power reservations and paper short selling. See the [feature comparison](docs/M33_COMPARISON.md) and [release status](PROGRESS.md) for verified behavior and deployment progress.

A personal paper trading app for a small group. React, Vite and TypeScript power the UI. A Hono Worker serves the API with Better Auth, Drizzle and Cloudflare D1. All trades use virtual cash and stay inside ApexPaper.

[Open ApexPaper](https://apexpaper.tradepractice.workers.dev) · [Desktop](docs/signed.png) · [Phone](docs/phone.png) · [Owner metrics](docs/analytics.png) · [Deployment](docs/DEPLOY.md)

[Project plan](PLAN.md) · [Current progress and next steps](PROGRESS.md) · [Original prototype walkthrough](design/README.md)

These screenshots use the practice feed and an isolated test database. The numbers include test traffic. The earlier standalone prototype lives in `design/`. It has no connection to the app database.

## Run locally

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run dev
```

This creates an ignored `.dev.vars` with a random development secret on first use, builds the UI, applies migrations to local D1 and serves the app on port 3000. No Cloudflare account is required for local development. For UI hot reload, keep that process running and run `npm run client` in a second terminal. Vite proxies API calls to the local Worker. Use one origin consistently for authentication.

Local state lives in `.wrangler/state`. Do not commit that directory or share its contents. The local and hosted databases are independent.

1. Sign up with a test email and unique password of at least ten characters. Click **Sign in** and then **New here? Create account**. This login has no email delivery, email verification or recovery flow. Use GitHub OAuth for a hosted group.
2. Open Markets. **Market data** is the default. Open the mode menu beside the page title to access the original **Practice** account or choose **Replay** under **My account → Advanced**. Switching from Practice to Market data opens the same symbol and time range. Switching back restores your last Practice symbol. Each starts with $100,000 USD. Watchlist entries are shared between feeds for the signed-in user.
3. Search by ticker or company, star a stock and toggle **Auto · 15s** to poll the selected symbol while the tab is active. Visible trends, rankings, holdings and selected charts follow the same toggle. US and Canadian prices pause outside scheduled sessions and resume after the next opening bell. This preference stays on for every selected chart and benchmark across navigation and reloads on the same browser. Last checked reports the app’s refresh time. The provider timestamp can stay unchanged while the market is closed or quotes are delayed.
4. Choose Buy or Sell, enter a whole number of shares, review and confirm. The chart marks buys in green and sales in red at quote time. Nearby fills on the same side are grouped by minute on 1D or by date on longer ranges. History lists each fill separately.
5. Use **Buy** or **Sell** on a holding to review an order. Select a recent trade to open its stock chart. **Since fill** shows the latest price change relative to each fill, including movement after a sale. It excludes realized gains and displays a dash if the quote is unavailable. Portfolio shows unrealized changes relative to remaining position cost. Total account return includes realized and unrealized gains. A missing price leaves the corresponding valuation unavailable.
6. Compare US market performance with VT, S&P 500 or Nasdaq Composite. GoSmart offers XEQT, VFV and ZNQ. Comparisons use local-currency price changes, with no dividend or FX adjustment. Practice retains XEQT for comparison.

## Portfolio and account resets

In **Portfolio**, select a column heading to sort and select it again to reverse the order. **Day gain/loss** includes the day's trades, settlement fees and credited income for each open symbol. The percentage uses opening exposure plus new purchases or short entries. The account total also includes positions closed today. Practice uses the last 24 hours. GoSmart shows values in CAD.

Check holdings and choose **Sell selected** to review full-position sales. Confirm after checking estimated proceeds and any FX costs. Each order is separate. US Market queues sales outside trading hours. GoSmart requires open markets and stops the batch if an order fails. Shorts, positions with pending sales and holdings above the one-million-share order limit need individual attention. Keep the page open and check each result before retrying.

In **My account**, check which account is active, then choose **Reset account** and confirm. This permanently removes its positions, orders, fills, fees and income, returns reinvestment to its default and restores US$100,000 or C$100,000. Market rankings reflect the new balance. Login, sharing settings, watchlists, other accounts and replay sessions are preserved.

## Profile and public rankings

Open your initials to edit your name, select English or 简体中文 and save your profile. **Advanced** contains History and Replay. All accounts start private. Joining [Rankings](https://apexpaper.tradepractice.workers.dev/#rankings) lets anyone see your display name, rank and total virtual Market net worth (cash plus holdings). If you joined before net worth was public, opt in again to appear. Opening a row shows current long and short Market holding symbols and pending buy and sell conditions. Use a nickname if you prefer. Opting out removes your listing on the next request. Open pages normally refresh every minute.

Rank uses total Market return on equal starting balances. Identical values tie. Missing prices leave a profile unranked. Practice and Replay are excluded. The server omits account identifiers, shares, individual cash balances, cost basis and the dollar reference and target for percentage rules.

**Share Market trade history** is a separate setting under **Show me in public rankings**. It defaults to off. If enabled, anyone can select **View trade history** under your name and browse all past and future Market fills, newest first, 20 per page. Each entry shows symbol, side, fill price and local time. Turning off either setting revokes the history link. Already loaded pages may show old information until they refresh.

**Share realized gains and losses** is available when Market trade history is public. It defaults to off for every account. Enabling it shows the dollar gain or loss and percentage for each past and future Market sale or cover on Rankings. For a short position, the result is the allocated opening proceeds less the cover cost. The result equals sale proceeds minus the average cost allocated to the sold shares. The percentage divides that result by the allocated cost. ETF payments are separate. Reinvestment purchases count toward average cost. Viewers may infer trade sizes and costs from these results. Clear the checkbox and save to hide results while keeping history public.

## Discover stocks and ETFs

Select **Total** above the scrolling list to replace the stock chart with account value, trade markers and benchmark comparisons. The series reconstructs historical balances from fills and distributions, marks positions using available price history, and ends at the current account value. US positions in GoSmart use historical CAD conversion rates. Missing observations can limit coverage. Benchmark lines compare relative price movement.

**Most active** starts with share volume. Sort the loaded list by volume, gainers, losers, price or symbol. The last sort and Watchlist choice are stored by account in this browser. The mini charts show the day trend. The Market snapshot combines up to 250 active stocks, 50 active ETFs and 19 familiar symbols and 12 bond ETFs from Yahoo Finance. It drops duplicates, unsupported listings and quotes from earlier sessions. Scroll past that first list to fetch more stock and ETF screeners in batches. Each added batch joins the current sort. The total depends on the provider and can change. The two views share loaded pages. Analyze filters and sorts the listings loaded so far. With a text filter active, choose **Load more listings** to request another batch. The Bonds filter uses the curated set of 12 ETFs. Reload the page for a fresh set of extra listings. The mix changes with market activity and availability. Practice lists the full simulated catalog. Use the main search to look up other supported stocks and ETFs.

Open [Analyze](https://apexpaper.tradepractice.workers.dev/#analyze) to browse the full snapshot. Filter by asset type, symbol or name. Sort by price, share volume or return over a day, week or year. Select a row for the chart, star a symbol to follow it or choose **Buy** to open a separate quote and the same order review as Markets. For a pending order without holdings, **Buy** stays beside **Cancel** while buying power is positive. With no buying power left, only **Cancel** appears. For holdings, **Cancel** appears beside **Sell**. Hover over or focus Cancel to see pending shares and amounts by side. Select it to review individual orders before cancelling one. Sell estimates use the trigger price or the latest available listing price for next-open orders. The table stays in place during a trade. Refresh with the button beside the latest quote time.

Day compares with the previous regular close. Week and Year compare with the close on or before the date seven days or one calendar year earlier, allowing up to six days for market closures. Switch **1Y trend** to **30D trend** for a shorter view. Each trend uses available daily closes and the listed price. When a stock has less than a year of prices, **All** and **All available** show the return and trend from the first available daily close. Year sorting uses that shorter return too. Missing history appears as a dash. All changes are price returns, without dividends. Practice uses its continuous simulated series. The Worker batches up to 20 symbols per history request. Sorting by week or year needs history for all matching symbols.

In Analyze, **Bonds** filters for bond ETFs, including Treasury, municipal, corporate and broad bond funds. These are exchange-traded shares. In Market, compare estimated duration and risk alongside trailing distribution yield and one-year total return. The daily estimate uses the latest change in the 10-year Treasury yield as a parallel shift. For hypothetical rate changes, open **My account → Advanced → Rate simulator** while signed in. The model ignores convexity, spread changes and currency effects. Practice remains price-only. **My holdings and orders** includes positions and pending orders outside the active snapshot. Sell opens the sell ticket, where you can also switch back to Buy. Cancel opens a list of individual orders for that symbol.

Market **1W** and **1M** compress overnight and weekend gaps to one sampling interval. The chart tooltip for these ranges uses Eastern time. **5Y** and **All** use weekly Market prices through the latest quote. All requests the available history since 1900. Practice simulates 20 years for All. Comparisons start at the earliest shared dates. Touch a point or use the arrow keys to inspect prices. The dashed baseline is the previous close for 1D, the starting price for longer ranges or zero for comparisons.

Charts use solid vertical lines for completed trades and dotted green buy or red sell lines for pending orders at submission time. Hover, tap or tab to a completed trade line for details beside the trade dot. Same-side fills in a minute on 1D or a day on longer charts show total shares and the weighted average fill price. Move away, tap elsewhere or press Escape to dismiss. Pending order times outside the range appear at the nearest edge. In-range price triggers also have a horizontal dotted line.

## Prices and execution

- **Practice** uses generated prices and sample volume for a fixed list of US stocks and ETFs. It makes no external requests. Try SpaceX (SPCX) or Anthropic (ANT). The simulated price history runs continuously. The weekly chart covers seven days and the annual chart covers one calendar year. Ranges sample the same underlying series on fixed time boundaries. These simulated dates can predate a real listing.
- **Market data** polls unofficial Yahoo Finance chart, search and most-active endpoints via the Worker. No quote API key is used. It needs HTTPS access to `query1.finance.yahoo.com`. Data may be delayed, incomplete, rate limited or unavailable. This is a best-effort personal integration. Check provider terms and exchange display rights before sharing data. This deployment starts in Market data and remembers subsequent feed changes on the device. The weekly market chart uses five trading sessions. New listings can have less history than the selected range. Check the dates shown below the chart.
- The Market account only accepts supported US-listed USD equities and ETFs. The server checks the provider's regular trading window and rejects stale quotes over two minutes old, implausible future quotes, unsupported instruments and prices that move more than 1% from review. A failed market request never substitutes practice data. Outside regular hours the ticket defaults to **Next market open**. A queued order requires confirmation.
- Immediate market orders use the latest reported price fetched on confirmation. It does not model the bid/ask spread, fees, partial fills, splits, individual stock dividends, slippage, leveraged buying or a brokerage connection. Historical highs and lows on the chart are based on sampled prices.
- Amounts are recorded in integer cents. A D1 trigger checks funds and shares and updates cash and remaining cost basis in the same transaction as the fill. An account-scoped unique request ID handles retries. Each account's history is loaded together, which suits small personal accounts.

## Paper short selling

In **US Market**, you can hold long and short positions in the same symbol at the same time. Buy and Sell manage the long shares. Short opens or increases the short position. Cover buys back borrowed shares. For example, 10 long and 4 short give you 6 net shares. Portfolio reports average cost and profit separately for each side. Batch selling only closes longs. Charts use hollow markers for Short and Cover. Rankings label both sides without exposing quantities. ETF distributions use positive net shares at the ex-date.

In **Practice**, close the opposite position first. Choose **Short**, enter whole shares, review, and confirm. Choose **Cover** from the chart or the holding to buy back some or all shares. Market shorts require a fresh regular-session quote. Practice is available anytime. Short and cover orders execute immediately without queuing or automatic rules. GoSmart and Replay remain long-only.

Shorting 100 shares at $50 locks the $5,000 proceeds and $5,000 of your own cash. With a starting balance of $100,000, buying power becomes $95,000 and net worth remains $100,000 at that price. Covering at $40 earns $1,000. Covering at $60 loses $1,000. Partial covers release a proportional share of the locked amount based on average entry price. Pending buys also reduce buying power.

This simulation assumes shares are available and omits borrow fees, dividend obligations, margin calls and forced liquidation. Rising prices can cause losses larger than the collateral. You can always close an eligible position even if that creates a deficit. Buying power then stays at zero until sufficient cash is available. A loss can cause pending buys to fail at execution.

Apply migrations through 0013 before enabling these routes. A short uses the existing Sell direction with a short flag. A cover uses Buy with the same flag. Portfolio shares are negative for short positions. Older clients and Workers cannot safely value accounts with these fills.

## Interest rates

Open **Market → Analyze → Bonds** for the US Treasury 3-month, 2-year, 10-year and 30-year par yields and the New York Fed effective federal funds rate. Select a rate to see its history. Daily changes use basis points relative to the preceding observation. The curve uses the latest shared date and labels the 10-year minus 2-year spread. The Fed rate can have a different date. FRED provides a fallback if primary sources are unavailable. Fetches are cached for an hour.

On a bond ETF’s **Total return** tab, enable **Compare with 10Y Treasury yield**. Green is cumulative fund return since the first shared date, blue is the annualized yield level. The headline return retains the whole fund history window. Issuer links provide fund-specific disclosures. The board uses illustrative duration and risk estimates even when a dated issuer metric is available.

## ETF returns and virtual income

In **Market → Analyze → Bonds**, open a fund to see total return with distributions reinvested at ex-date closes. **Price** shows trading markers, ranges and benchmarks. **Yield history** divides the trailing twelve months of reported distributions by each close. **Distributions** groups dollars per share by ex-dividend month. These views also work for supported equity ETFs such as SPY and QQQ. The calculator assumes a constant yield and price, optionally compounding monthly. Future income is uncertain. These estimates are independent of the paper wallet.

**Portfolio → ETF income** shows virtual cash received since rollout. For each Yahoo-reported USD ETF distribution with an ex-date after rollout, the simulation uses net shares held before that date, even if sold later. Payments round to cents. Checks begin seven calendar days after the ex-date during weekday trading hours. The simulation does not use issuer pay dates. Backlogs and provider gaps can delay or prevent payment.

Cash is the default. Optional automatic reinvestment spends only that payment on whole shares if the fund is still held and a fresh regular-session quote is available. Remaining cash stays in the wallet. Total account returns and opt-in rankings include the wallet and marked shares. Open position P&L remains price-based. Payments are private. Reinvestment buys appear in normal trade history, including separately opted-in public history.

## Queued and automatic paper orders

In **Market data**, select Buy or Sell and specify a whole number of shares. Choose an order type, select **Review order**, and confirm. The Worker keeps checking even when the app is closed. All examples use virtual cash.

| Order type | Execution |
| --- | --- |
| Next market open | Fills at the first eligible quote the Worker observes in a regular session. The price can differ from both the prior close and the official opening print. |
| Target price | Buy or sell at or above a price, or at or below a price. A $100 buy trigger can fill at $98 when a quote drops below $100. |
| Percentage change | Choose a rise or drop relative to the last price shown at review or your average cost. The reference stays fixed. A 5% rise from $100 triggers at $105. A 10% drop from $120 triggers at $108. |

The scheduler checks about once per minute during US trading hours. Each order runs once and remains pending until filled, rejected or cancelled. The checked quote determines the fill. Short price moves between checks can be missed. Missing or stale quotes leave the order pending. These are conditional paper market orders with no price guarantee. Average cost is rounded to the cent. A rise rounds the target up to the next whole cent and a drop rounds it down. Multiple rules are independent.

**Pending orders** appears under the chart and in Portfolio and History. The next scheduled open is shown in Eastern time using standard US stock exchange holidays. Unexpected closures can change the schedule. Orders still require an eligible quote and any trigger conditions. Cancel a pending order before it fills. Review past orders in History. The USD Market account reserves cash for pending buys at the latest verified quote for next-open orders and at the trigger price for automatic orders. For example, queuing a $50,000 buy against $100,000 leaves $50,000 of buying power. Your portfolio value still includes the reserved cash. Cancelling or rejecting an order releases the reservation. A fill charges the actual price once and can use additional free cash if the price rises. Pending sells do not reserve shares. An order with insufficient buying power or shares at execution is rejected in full. Practice and Replay keep their separate execution models.

## Historical replay

Sign in and open [Replay](https://apexpaper.tradepractice.workers.dev/#replay). Enter a US ticker or find a company in the header. Pick a past start date. Each replay gets a separate $100,000 paper account for one symbol. The server freezes up to 365 calendar days of Yahoo Finance daily closes, excluding the current UTC date. Only dates with both a stock close and an S&P 500 close are used. The first shared session can be later than the requested date.

**Play** advances by 1, 5 or 20 trading days per second. **Next day** advances one close. Interacting with the trade ticket pauses playback. Orders fill at the historical close on screen. The chart reveals prices through the selected day, with future days already buffered in the browser for smooth playback. This is a personal exercise. Anyone inspecting network responses can see the buffered prices.

**Returns** compares the stock, your cash plus shares and the S&P 500 from the first available close. The difference is measured in percentage points. The calculation uses price returns without dividends, interest or fees. Each trade is saved in D1. Pause before leaving to save your place. Open **Saved replays** to resume an exercise. Starting another replay leaves the previous one intact. Market and Practice portfolios, trade histories and site fill counts exclude replay transactions.

## How many people used it?

After signing in, open the initials menu and copy your own **Account ID**. The operator of the database grants analytics access separately for each environment. For local D1, run

```sh
npm run owner:local -- YOUR_ACCOUNT_ID
```

Reload and open **My account → Site activity**. The first person to sign up receives no automatic privileges. A monitor sees aggregate counts for today, seven days and thirty days in UTC, plus total registrations. For hosted setup and revocation see [Deployment](docs/DEPLOY.md).

| Metric | What it counts |
|---|---|
| Browsers | Unique random local browser IDs across the period, including visitors who never sign in |
| Loads | Application loads, including reloads and returns from sign-in |
| Users | Distinct signed-in accounts that loaded or refreshed their profile |
| Fills | Confirmed paper buys and sells across both feeds |

Counts estimate visitors. A person using two browsers may count twice. Shared devices, blocked storage, bots and fabricated visit events can affect the totals. Analytics records do not store IP addresses. Better Auth may separately store session IP and user-agent metadata. Visit and active-account rows older than 30 UTC dates are removed when a new daily browser visit is recorded. These counts measure app activity, not Cloudflare requests or remaining quotas.

## Validation

```sh
npm test
npx playwright install chromium
npm run test:e2e
npm run check:deploy
```

The browser suite uses system Chromium when available, a separate Worker on port 3100 and an isolated D1 database under `.wrangler/e2e`. It tests account isolation, watchlists, persistence, concurrent orders, duplicates, poor connectivity, polling, mobile layout, trade markers and monitoring permissions. The unit tests use market fixtures. The deployment check builds a Worker without uploading.

With the server running, use `npm run check:market` to check actual upstream connectivity. Pass a hosted origin after `--` to check a deployment. This read-only test requests NVDA, Apple search results and the most-active list. Append `--ranges` to check SpaceX and Anthropic search, weekly and annual charts in both feeds. Append `--analyze` to verify reference prices and trends for six stocks and ETFs. A successful response does not establish exchange-wide real-time coverage.

## Structure

- `src/` contains the React dashboard, chart, order review, account and usage UI.
- `worker/` contains API handlers, market adapter and authentication.
- `migrations/` contains D1 schema and trade settlement.
- `shared.ts` defines shared types, units and formatting.
- `public/marks.svg` uses Simple Icons (CC0). Trademarks belong to their respective owners. The app also uses Inter (SIL OFL) and Lucide (ISC and MIT).
