-- Sharing execution prices does not authorize disclosure of dollar results.
ALTER TABLE profile_settings ADD COLUMN shareResults INTEGER NOT NULL DEFAULT 0 CHECK(shareResults IN (0,1));
