# RBC GoSmart paper account

## Local prototype

Sign in, open My account → RBC GoSmart · CAD simulator, then choose Open paper account. A second visit resumes the same private C$100,000 account. TSX stocks and ETFs trade in CAD during the regular session with an eligible quote. The order review shows an explicit direct fee in CAD. Zero must be entered deliberately. A buy reduces cash by price × shares + fee. A sale credits price × shares − fee. The ledger records both sides in integer cents. The last 50 fills appear on screen.

**No official fee schedule is loaded.** Manually entered charges are scenario inputs. The prototype does not model US trades, currency exchange, distributions, service fees, partial fills or automatic orders. A CAD purchase of a CAD listing needs no USD conversion in this simulation. Expenses already embedded in actual fund or depositary receipt prices should never be subtracted again.

## Evidence needed before applying fees automatically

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
