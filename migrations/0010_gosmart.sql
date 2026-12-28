-- One optional CAD simulation per login. US portfolio tables remain independent.
CREATE TABLE cad_accounts (
 owner TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 opened INTEGER NOT NULL
);
CREATE TABLE cad_fills (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 owner TEXT NOT NULL REFERENCES cad_accounts(owner) ON DELETE CASCADE,
 requestId TEXT NOT NULL,
 symbol TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity != 0),
 price INTEGER NOT NULL CHECK(price > 0),
 fee INTEGER NOT NULL CHECK(fee >= 0),
 cash INTEGER NOT NULL CHECK(cash >= 0),
 quoteTime INTEGER NOT NULL,
 created INTEGER NOT NULL,
 UNIQUE(owner, requestId)
);
CREATE INDEX cad_history ON cad_fills(owner,id);
