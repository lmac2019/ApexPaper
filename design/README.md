# ApexPaper · Original design walkthrough

This walkthrough covers the standalone prototype. See the [project plan](../PLAN.md) and [app guide](../README.md) for the current Cloudflare implementation.

A practice account for learning how prices, purchases and sales affect a portfolio. All money is virtual. No broker order routing.

[Open the clickable design](index.html) · [Desktop](desktop.png) · [Phone](mobile.png)

[Dark comparison chart](comparison.png) · [Dark phone view](dark-mobile.png) · [Portfolio returns](portfolio.png)

The design runs as one HTML file. Download it and open it in a browser, or run `python3 -m http.server 3000 --directory design` from the repository root. It contains eight sample U.S. stocks, simulated benchmarks and one prefilled demo account. Reloading resets the trades and watchlist. The moon or sun button switches themes and remembers the choice when browser storage is available. This prototype has no sign-in or external data connection.

## Walk through the design

1. Open Markets. Compare most-active stocks by session share volume. Each row shows the symbol, volume, price trend, current price and daily percentage change. On phones, tap Stock list.
2. Press / and type Tesla or TSLA. Pick the result, star it, and find it under Watchlist. The selected symbol drives both the chart and order ticket.
3. Switch on Real-time to simulate updates every two seconds. Switch chart ranges to compare trends. In production, label the feed, coverage, timestamp, delay and connection status explicitly.
4. Enter two shares and review a buy. Check estimated cost and remaining buying power. Confirm to see the simulated fill in Recent trades. Sell one share. Try selling more than you hold.
5. Check Portfolio for remaining shares, average cost and unrealized profit or loss. History lists fills newest first. Select a symbol to return to Markets.

## Reading the chart and portfolio

- Vertical green lines mark buys and red lines mark sells. The intraday view groups trades by side at the same minute. Longer ranges group the sample session’s purchases by day. New trades use the simulated clock at 2:30 PM ET.
- Portfolio shows each holding’s unrealized dollar gain or loss and percentage return relative to its cost. Account return includes realized and unrealized gains relative to the initial $100,000.
- Toggle XEQT, the S&P 500 or the Nasdaq Composite individually or together. The chart shows percentage changes from each series’ first price over the selected period. Trade markers stay anchored to time. Clear the comparisons to restore dollar prices.
- These comparisons are simulated price returns in each instrument’s quoted currency, excluding dividends and exchange-rate changes. For live data, verify Canadian ETF and index coverage separately, align timestamps across trading calendars and label any missing or delayed series.

