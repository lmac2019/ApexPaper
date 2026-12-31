-- Market orders affect the long side only. Keep Practice mutually exclusive.
-- Preserve the separate buying power trigger, signed holdings and existing balances.
DROP TRIGGER settle_short;
CREATE TRIGGER settle_short AFTER INSERT ON trades WHEN NEW.short=1 BEGIN
 INSERT INTO wallets(owner,feed) VALUES(NEW.owner,NEW.feed) ON CONFLICT DO NOTHING;
 SELECT RAISE(ABORT,'Conflicting position') WHERE NEW.feed='practice' AND EXISTS(
   SELECT 1 FROM positions WHERE owner=NEW.owner AND feed=NEW.feed AND symbol=NEW.symbol
 );
 SELECT RAISE(ABORT,'Insufficient shares') WHERE NEW.side='Buy' AND NEW.shares>
 coalesce((SELECT shares FROM shorts WHERE owner=NEW.owner AND feed=NEW.feed AND symbol=NEW.symbol),0);
 UPDATE wallets SET
   debit=debit+CASE WHEN NEW.side='Buy' THEN max(0,NEW.price*NEW.shares-cash) ELSE 0 END,
   cash=CASE NEW.side WHEN 'Sell' THEN cash+NEW.price*NEW.shares ELSE max(0,cash-NEW.price*NEW.shares) END
 WHERE owner=NEW.owner AND feed=NEW.feed;
 INSERT INTO shorts(owner,feed,symbol,shares,basis)
 SELECT NEW.owner,NEW.feed,NEW.symbol,NEW.shares,NEW.price*NEW.shares WHERE NEW.side='Sell'
 ON CONFLICT(owner,feed,symbol) DO UPDATE SET shares=shares+excluded.shares,basis=basis+excluded.basis;
 UPDATE shorts SET basis=basis-CAST(round(1.0*basis*NEW.shares/shares) AS INTEGER),shares=shares-NEW.shares
 WHERE NEW.side='Buy' AND owner=NEW.owner AND feed=NEW.feed AND symbol=NEW.symbol;
 DELETE FROM shorts WHERE owner=NEW.owner AND feed=NEW.feed AND symbol=NEW.symbol AND shares=0;
END;

DROP TRIGGER settle;
CREATE TRIGGER settle AFTER INSERT ON trades WHEN NEW.short=0 BEGIN
 SELECT RAISE(ABORT,'Conflicting position') WHERE NEW.feed='practice' AND EXISTS(
   SELECT 1 FROM shorts WHERE owner=NEW.owner AND feed=NEW.feed AND symbol=NEW.symbol
 );
 INSERT INTO wallets(owner,feed) VALUES(NEW.owner,NEW.feed) ON CONFLICT DO NOTHING;
 INSERT INTO positions(owner,feed,symbol,shares,basis)
 VALUES(NEW.owner,NEW.feed,NEW.symbol,0,0) ON CONFLICT DO NOTHING;

 SELECT RAISE(ABORT,'Insufficient cash') WHERE NEW.side='Buy' AND
   NEW.price*NEW.shares>(SELECT cash FROM wallets WHERE owner=NEW.owner AND feed=NEW.feed);
 SELECT RAISE(ABORT,'Insufficient shares') WHERE NEW.side='Sell' AND
   NEW.shares>(SELECT shares FROM positions WHERE owner=NEW.owner AND feed=NEW.feed AND symbol=NEW.symbol);

 UPDATE wallets SET cash=cash+(CASE NEW.side WHEN 'Buy' THEN -1 ELSE 1 END)*NEW.shares*NEW.price
 WHERE owner=NEW.owner AND feed=NEW.feed;
 UPDATE positions SET
   basis=CASE NEW.side WHEN 'Buy' THEN basis+NEW.shares*NEW.price
     ELSE basis-CAST(round(1.0*basis*NEW.shares/shares) AS INTEGER) END,
   shares=shares+CASE NEW.side WHEN 'Buy' THEN NEW.shares ELSE -NEW.shares END
 WHERE owner=NEW.owner AND feed=NEW.feed AND symbol=NEW.symbol;
 DELETE FROM positions WHERE owner=NEW.owner AND feed=NEW.feed AND symbol=NEW.symbol AND shares=0;
END;
