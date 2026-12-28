-- A new random link is issued on opt-in. Existing public profiles share no fills.
ALTER TABLE profile_settings ADD COLUMN historyKey TEXT;
CREATE UNIQUE INDEX public_history ON profile_settings(historyKey) WHERE historyKey IS NOT NULL;
