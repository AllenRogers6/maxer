CREATE TABLE IF NOT EXISTS workspace_sync_profile_deletions (
  profile_id TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL,
  CHECK (length(profile_id) BETWEEN 1 AND 80)
);
CREATE INDEX IF NOT EXISTS workspace_sync_profile_deletions_deleted_idx
  ON workspace_sync_profile_deletions(deleted_at);
