CREATE TABLE user (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 emailVerified INTEGER NOT NULL, image TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE TABLE session (
 id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 token TEXT NOT NULL UNIQUE, expiresAt INTEGER NOT NULL, ipAddress TEXT, userAgent TEXT,
 createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE INDEX session_owner ON session(userId);
CREATE TABLE account (
 id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 providerId TEXT NOT NULL, accountId TEXT NOT NULL, password TEXT,
 accessToken TEXT, refreshToken TEXT, idToken TEXT, accessTokenExpiresAt INTEGER,
 refreshTokenExpiresAt INTEGER, scope TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL,
 UNIQUE(providerId,accountId)
);
CREATE INDEX account_owner ON account(userId);
CREATE TABLE verification (
 id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL,
 expiresAt INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE INDEX verification_identifier ON verification(identifier);
CREATE TABLE rateLimit (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, count INTEGER NOT NULL, lastRequest INTEGER NOT NULL);

-- Each feed has a separate virtual USD account. All monetary amounts are integer cents.
CREATE TABLE wallets (
 owner TEXT NOT NULL REFERENCES user(id), feed TEXT NOT NULL CHECK(feed IN ('market','practice')),
 cash INTEGER NOT NULL DEFAULT 10000000 CHECK(cash>=0),
 PRIMARY KEY(owner,feed)
) STRICT;
CREATE TABLE positions (
 owner TEXT NOT NULL, feed TEXT NOT NULL, symbol TEXT NOT NULL,
 shares INTEGER NOT NULL CHECK(shares>=0), basis INTEGER NOT NULL CHECK(basis>=0),
 PRIMARY KEY(owner,feed,symbol), FOREIGN KEY(owner,feed) REFERENCES wallets(owner,feed)
) STRICT;
CREATE TABLE trades (
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES user(id), feed TEXT NOT NULL,
 requestId TEXT NOT NULL, symbol TEXT NOT NULL, side TEXT NOT NULL CHECK(side IN ('Buy','Sell')),
 shares INTEGER NOT NULL CHECK(shares BETWEEN 1 AND 1000000),
 price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 100000000),
 quoteTime INTEGER NOT NULL, created INTEGER NOT NULL,
 UNIQUE(owner,feed,requestId)
) STRICT;
CREATE INDEX trades_history ON trades(owner,feed,id DESC);

-- An insert and all its trigger changes commit or roll back as one SQLite statement.
-- D1 serializes writes. Balance and position checks run inside that statement.
CREATE TRIGGER settle AFTER INSERT ON trades BEGIN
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

CREATE TABLE favorites (
 owner TEXT NOT NULL REFERENCES user(id), symbol TEXT NOT NULL, PRIMARY KEY(owner,symbol)
) STRICT;
CREATE TABLE visits (
 day TEXT NOT NULL, browser TEXT NOT NULL, loads INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(day,browser)
) STRICT;
CREATE TABLE activity (
 day TEXT NOT NULL, owner TEXT NOT NULL REFERENCES user(id), PRIMARY KEY(day,owner)
) STRICT;
