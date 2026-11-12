CREATE TABLE vault_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL CHECK (version = 1),
  master_salt TEXT NOT NULL,
  master_wrapped_key TEXT NOT NULL,
  recovery_salt TEXT NOT NULL,
  recovery_wrapped_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE vault_credentials (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE REFERENCES connected_accounts(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX vault_credentials_updated_idx ON vault_credentials(updated_at);

CREATE TABLE vault_unlock_attempts (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)
);
