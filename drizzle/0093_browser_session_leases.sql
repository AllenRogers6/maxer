ALTER TABLE browser_assistance_sessions ADD COLUMN instance_id TEXT;
ALTER TABLE browser_assistance_sessions ADD COLUMN heartbeat_at TEXT;
ALTER TABLE browser_assistance_sessions ADD COLUMN lease_expires_at TEXT;

UPDATE browser_assistance_sessions
SET lease_expires_at = CURRENT_TIMESTAMP
WHERE state IN ('running','paused') AND lease_expires_at IS NULL;

CREATE INDEX browser_assistance_lease_idx
  ON browser_assistance_sessions(state, lease_expires_at);
