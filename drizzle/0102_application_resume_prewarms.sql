CREATE TABLE application_resume_prewarms (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES application_sessions(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL UNIQUE REFERENCES application_session_items(id) ON DELETE CASCADE,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','skipped','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  available_at TEXT NOT NULL,
  lease_owner TEXT,
  lease_expires_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX application_resume_prewarms_due_idx
  ON application_resume_prewarms(status, available_at, lease_expires_at);
