CREATE TABLE IF NOT EXISTS workspace_personalization_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  preferences_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(name) BETWEEN 1 AND 80),
  CHECK (length(description) <= 300)
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_personalization_profiles_name_unique
  ON workspace_personalization_profiles(lower(name));
CREATE INDEX IF NOT EXISTS workspace_personalization_profiles_updated_idx
  ON workspace_personalization_profiles(updated_at);

CREATE TABLE IF NOT EXISTS workspace_sync_imports (
  bundle_id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  imported_count INTEGER NOT NULL DEFAULT 0,
  CHECK (length(bundle_id) BETWEEN 1 AND 80),
  CHECK (length(fingerprint) = 64),
  CHECK (imported_count BETWEEN 0 AND 30)
);
