-- Integer cents held only while the buy is pending. Wallet cash stays intact
-- until settlement, so reservations never change equity or public rankings.
ALTER TABLE market_orders ADD COLUMN reservedCash INTEGER NOT NULL DEFAULT 0 CHECK(reservedCash>=0);

-- Older next-open orders did not store a creation quote. Preserve them and
-- recheck affordability at execution if there is no known price to reserve.
UPDATE market_orders SET reservedCash=shares*coalesce(target,observedPrice,0)
 WHERE status='pending' AND side='Buy';

CREATE INDEX reserved_buys ON market_orders(owner,reservedCash)
 WHERE status='pending' AND side='Buy';

-- Also protect immediate purchases against concurrent order creation.
-- fill_market_order inserts the trade after changing status, so the filling
-- order's own reservation has already been released inside this transaction.
CREATE TRIGGER protect_reserved_cash BEFORE INSERT ON trades
WHEN NEW.feed='market' AND NEW.side='Buy' BEGIN
 SELECT RAISE(ABORT,'Insufficient cash')
 WHERE NEW.shares*NEW.price + (
   SELECT coalesce(sum(reservedCash),0) FROM market_orders
   WHERE owner=NEW.owner AND status='pending' AND side='Buy'
 ) > coalesce((SELECT cash FROM wallets WHERE owner=NEW.owner AND feed='market'),10000000);
END;
