-- No row or a NULL public name means the account is private.
-- Keep approved public names separate from identity provider updates.
CREATE TABLE profile_settings (
  owner TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','zh-CN')),
  publicName TEXT CHECK(length(publicName) BETWEEN 1 AND 64)
) STRICT;
