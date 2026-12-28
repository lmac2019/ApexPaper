-- Earlier opt-ins explicitly excluded public portfolio values.
ALTER TABLE profile_settings ADD COLUMN shareValue INTEGER NOT NULL DEFAULT 0 CHECK (shareValue IN (0,1));
