CREATE TABLE browser_assistance_sessions (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES connected_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('greenhouse','lever')),
  state TEXT NOT NULL CHECK (state IN ('running','paused','interrupted','stopped')),
  attention_type TEXT,
  attention_message TEXT,
  started_at TEXT NOT NULL,
  interrupted_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX browser_assistance_application_idx
  ON browser_assistance_sessions(application_id, account_id, updated_at);
