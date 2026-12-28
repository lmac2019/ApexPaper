-- Pending orders belong only to the Market wallet. Prices are integer cents.
CREATE TABLE market_orders (
  owner TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('Buy','Sell')),
  shares INTEGER NOT NULL CHECK(shares BETWEEN 1 AND 1000000),
  kind TEXT NOT NULL CHECK(kind IN ('open','price','percent')),
  direction TEXT CHECK(direction IN ('above','below')),
  target INTEGER CHECK(target BETWEEN 1 AND 100000000),
  reference TEXT CHECK(reference IN ('last','cost')),
  base INTEGER CHECK(base BETWEEN 1 AND 100000000),
  bps INTEGER CHECK(bps>0),
  created INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','filled','cancelled','rejected')),
  checked INTEGER NOT NULL DEFAULT 0,
  resolved INTEGER,
  observedPrice INTEGER,
  quoteTime INTEGER,
  PRIMARY KEY(owner,id),
  CHECK((kind='open' AND direction IS NULL AND target IS NULL) OR
        (kind!='open' AND direction IS NOT NULL AND target IS NOT NULL)),
  CHECK((kind='percent' AND reference IS NOT NULL AND base IS NOT NULL AND bps IS NOT NULL) OR
        (kind!='percent' AND reference IS NULL AND base IS NULL AND bps IS NULL)),
  CHECK((status='pending')=(resolved IS NULL)),
  CHECK(status!='filled' OR (observedPrice IS NOT NULL AND quoteTime IS NOT NULL AND quoteTime>=created))
) STRICT;

CREATE INDEX orders_due ON market_orders(checked,created) WHERE status='pending';
CREATE INDEX orders_owner ON market_orders(owner,created DESC);

-- A single conditional update wins against cancellations and other workers.
-- The existing settle trigger moves cash and shares inside the very same write.
CREATE TRIGGER fill_market_order AFTER UPDATE OF status ON market_orders
WHEN OLD.status='pending' AND NEW.status='filled' BEGIN
  INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created)
  VALUES(NEW.owner,'market','order-'||NEW.id,NEW.symbol,NEW.side,NEW.shares,
         NEW.observedPrice,NEW.quoteTime,NEW.resolved);
END;
