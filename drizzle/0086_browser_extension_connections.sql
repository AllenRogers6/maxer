CREATE TABLE browser_extension_connections (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  permissions_json TEXT NOT NULL DEFAULT '["jobs:read","jobs:write"]',
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT,
  CHECK (length(name) BETWEEN 1 AND 80)
);

CREATE INDEX browser_extension_connections_owner_idx
  ON browser_extension_connections(owner_id, revoked_at, created_at);
