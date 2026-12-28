-- Each replay owns a frozen copy of daily closes and its own paper account.
-- No changes to the Market and Practice wallets or their trade triggers.
CREATE TABLE replay_sessions (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  start TEXT NOT NULL,
  created INTEGER NOT NULL,
  bars TEXT NOT NULL CHECK (json_array_length(bars) BETWEEN 2 AND 366),
  cursor INTEGER NOT NULL DEFAULT 0 CHECK (cursor >= 0 AND cursor < json_array_length(bars)),
  cash INTEGER NOT NULL DEFAULT 10000000 CHECK (cash >= 0),
  shares INTEGER NOT NULL DEFAULT 0 CHECK (shares >= 0),
  trades TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(trades))
) STRICT;
CREATE INDEX replay_owner ON replay_sessions(owner, created DESC);
