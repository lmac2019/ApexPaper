-- Only virtual Market accounts receive ETF income. Existing accounts default to cash.
ALTER TABLE wallets ADD COLUMN reinvest INTEGER NOT NULL DEFAULT 0 CHECK(reinvest IN (0,1));
CREATE TABLE income (
 owner TEXT NOT NULL REFERENCES user(id),symbol TEXT NOT NULL,exDate INTEGER NOT NULL,
 credited INTEGER NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),shares INTEGER NOT NULL CHECK(shares>0),
 buyPrice INTEGER, quoteTime INTEGER,
 reinvested INTEGER NOT NULL DEFAULT 0 CHECK(reinvested>=0 AND reinvested<=amount),
 PRIMARY KEY(owner,symbol,exDate)
) STRICT;
CREATE TRIGGER credit_income AFTER INSERT ON income BEGIN
 UPDATE wallets SET cash=cash+NEW.amount WHERE owner=NEW.owner AND feed='market';
 INSERT INTO trades(owner,feed,requestId,symbol,side,shares,price,quoteTime,created)
 SELECT NEW.owner,'market','income-'||NEW.symbol||'-'||NEW.exDate,NEW.symbol,'Buy',
 NEW.amount/NEW.buyPrice,NEW.buyPrice,NEW.quoteTime,NEW.credited
 WHERE NEW.buyPrice>0 AND NEW.amount>=NEW.buyPrice
 AND EXISTS(SELECT 1 FROM wallets WHERE owner=NEW.owner AND feed='market' AND reinvest=1)
 AND EXISTS(SELECT 1 FROM positions WHERE owner=NEW.owner AND feed='market' AND symbol=NEW.symbol);
 UPDATE income SET reinvested=NEW.amount/NEW.buyPrice*NEW.buyPrice
 WHERE owner=NEW.owner AND symbol=NEW.symbol AND exDate=NEW.exDate AND changes()=1;
END;
CREATE TABLE fund_checks(symbol TEXT PRIMARY KEY,checked INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE INDEX income_trades ON trades(symbol,created,owner) WHERE feed='market';
CREATE TABLE income_start(started INTEGER NOT NULL) STRICT;
INSERT INTO income_start VALUES(unixepoch()*1000);
INSERT INTO fund_checks(symbol) SELECT DISTINCT symbol FROM trades WHERE feed='market';
CREATE TRIGGER track_fund AFTER INSERT ON trades WHEN NEW.feed='market' BEGIN
 INSERT INTO fund_checks(symbol) VALUES(NEW.symbol) ON CONFLICT DO NOTHING;
END;
