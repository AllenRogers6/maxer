ALTER TABLE preferences ADD COLUMN session_idle_timeout_minutes INTEGER NOT NULL DEFAULT 30
  CHECK(session_idle_timeout_minutes IN (0, 5, 10, 15, 30, 60, 120));
ALTER TABLE preferences ADD COLUMN vault_idle_timeout_minutes INTEGER NOT NULL DEFAULT 5
  CHECK(vault_idle_timeout_minutes IN (0, 5, 10, 15, 30, 60, 120));
