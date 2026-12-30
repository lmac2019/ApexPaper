# RBC GoSmart paper account

## Reconstructed trading desk

Sign in and select your initials to open **My account → Trading accounts**. Select **+ Open account** beside RBC GoSmart. Return to the same menu to switch accounts.

Within GoSmart, select **Canada · CAD** or **US · USD + FX** to change the chart, search, most active list and Analyze data. The starting symbols are RY.TO and AAPL. Both venues use the same CAD cash and watchlist. Max checks the available CAD balance after rounding both conversion and fees at each applicable tier.

Each login has one private C$100,000 ledger. Canadian listings use the Yahoo suffixes .TO, .V, .NE or .CN. The server checks the venue, currency, instrument, session and price. US listings settle in CAD. Re-select a position or recent fill to load its chart. The chart uses all matching account fills. Markets shows the three latest trades. Since fill compares the current CAD price with the CAD execution price before fees. US fills keep the USD execution price and show the CAD settlement and FX cost. Portfolio and History use the full CAD ledger. Buy and sell reviews from Analyze and Portfolio use the same CAD settlement rules as Markets.

## Account navigation and returns

The account selector remembers the last account per login on this browser. CAD routes include `#cad/analyze`, `#cad/portfolio` and `#cad/history`. Rankings remain based on the public USD Market account. Analyze uses Canadian market data with a Canadian bond ETF filter, followed by TSX and TSX Venture directory pages. US listings remain accessible from the trading desk.

CAD cost basis includes the original conversion and fees. Selling removes a proportional share of basis, rounded to cents. Realized profit is the CAD proceeds less that basis. The daily comparison uses the latest quoted session, restoring the previous closing cash and shares before applying previous closes and FX rates. Missing required prices display a dash.

## M33 simulation rules

These estimates reproduce the archived Worker. They are not a current RBC fee quote. CAD trades have no simulated direct charge. The model excludes service charges and regulatory fees. Expenses already reflected in an ETF or depositary receipt price are never subtracted again.

For US orders, use the most recent [Bank of Canada daily observation](https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=14) strictly before the quote date, within seven days. Both the previous session and the current session need rates. Mark holdings at the reference rate. Convert the gross USD value to CAD and round to cents. Compute a separate estimated CAD cost on each buy and sale, rounded to cents.

| Gross order in USD | CAD cost per US dollar |
| --- | ---: |
| Under $25,000 | 0.0230 |
| $25,000 to under $60,000 | 0.0160 |
| $60,000 or more | 0.0145 |

At 1.4000, a US$100 buy costs C$142.30 and a sale at the same price returns C$137.70. The server recalculates at confirmation and rejects a changed rate, price or account version. Existing fills retain their original fees. Closed orders are rejected in this reconstruction, as in M33.

## Evidence needed for broker parity

Obtain the current GoSmart-specific terms, dated commission schedule, eligible security lists and amendments from RBC Direct Investing. Save the effective date, link, page and relevant exceptions for each rule. Confirm that the account type and trading channel match. Do not use a different RBC product's standard fees as a fallback.

| Question to check | Test once verified |
| --- | --- |
| Which trades qualify for waivers, if any? Are limits per client or per account? | Last free trade, next paid trade, rollover date, cancelled order and retry |
| Do fees vary by security, listing, order channel, size, partial fills or trading day? | Buy and sell both eligible and excluded securities, including a Canadian ETF |
| What account maintenance, transfer, closure, statement or other service charges apply? | Charge only for an actual simulated event, respecting thresholds, taxes and waivers |
| Which accounts and currencies are supported? When does RBC convert FX and at what rate? | Do not infer a fixed spread from one example. If quote-dependent, label estimates and show the rate and direction |
| Are any exchange, regulatory or product charges passed through directly? | Record per-line amounts and currency. Exclude expenses embedded in prices |

Implement verified rules on the server. Store the rule version and fee breakdown with each fill. Recalculate at confirmation and ask for a new review if the amount changes. Count free trades only after a successful fill under the applicable rule. Preserve historical manually entered charges when switching schedules.

## Release checks

Verify fresh Canadian quotes, symbol search, currency, listing and quote age during a TSX session. A delayed quote must never authorize a fill. Confirm the simulator cannot affect USD cash, US orders or public rankings. Test the additive migration on local D1 before a production release.
