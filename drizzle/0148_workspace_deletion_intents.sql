CREATE TABLE IF NOT EXISTS workspace_deletion_intents (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  CHECK (length(id) = 36)
);
