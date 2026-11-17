CREATE TABLE browser_profiles (
  account_id TEXT PRIMARY KEY REFERENCES connected_accounts(id) ON DELETE CASCADE,
  driver TEXT NOT NULL CHECK (driver IN ('playwright','nodriver')),
  ciphertext TEXT NOT NULL,
  snapshot_bytes INTEGER NOT NULL DEFAULT 0 CHECK (snapshot_bytes BETWEEN 0 AND 52428800),
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE application_adapters (
  id TEXT PRIMARY KEY,
  platform_id TEXT NOT NULL REFERENCES application_platforms(id) ON DELETE RESTRICT,
  employer_name TEXT NOT NULL CHECK (length(employer_name) BETWEEN 1 AND 160),
  host TEXT NOT NULL CHECK (length(host) BETWEEN 1 AND 253),
  permission_status TEXT NOT NULL DEFAULT 'unreviewed' CHECK (permission_status IN ('unreviewed','declared','approved','blocked')),
  evidence_url TEXT,
  permission_notes TEXT,
  allowed_capabilities_json TEXT NOT NULL DEFAULT '[]',
  max_daily_submissions INTEGER NOT NULL DEFAULT 3 CHECK (max_daily_submissions BETWEEN 1 AND 25),
  max_concurrency INTEGER NOT NULL DEFAULT 1 CHECK (max_concurrency BETWEEN 1 AND 2),
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(platform_id, host, employer_name)
);
CREATE INDEX application_adapters_permission_idx ON application_adapters(permission_status, host);
CREATE TABLE application_sessions (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('prepare','automatic')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','paused','stopped','completed','failed')),
  max_concurrency INTEGER NOT NULL DEFAULT 1 CHECK (max_concurrency BETWEEN 1 AND 2),
  daily_quota INTEGER NOT NULL DEFAULT 3 CHECK (daily_quota BETWEEN 1 AND 25),
  pause_reason TEXT,
  automatic_consent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX application_sessions_status_idx ON application_sessions(status, updated_at);
CREATE TABLE application_session_items (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES application_sessions(id) ON DELETE CASCADE,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  adapter_id TEXT REFERENCES application_adapters(id) ON DELETE SET NULL,
  account_id TEXT REFERENCES connected_accounts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','preparing','ready','awaiting_approval','submitting','submitted','needs_user','paused','blocked','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  review_json TEXT,
  submission_result TEXT,
  submitted_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(session_id, application_id)
);
CREATE UNIQUE INDEX application_session_active_application_idx ON application_session_items(application_id)
  WHERE status IN ('queued','preparing','ready','awaiting_approval','submitting','needs_user');
CREATE INDEX application_session_items_queue_idx ON application_session_items(session_id, status, created_at);
CREATE TABLE application_answer_drafts (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  question_key TEXT NOT NULL CHECK (length(question_key) BETWEEN 1 AND 160),
  ciphertext TEXT NOT NULL,
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(application_id, question_key)
);
CREATE INDEX application_answer_drafts_application_idx ON application_answer_drafts(application_id, updated_at);
