ALTER TABLE browser_assistance_sessions RENAME TO browser_assistance_sessions_old;

CREATE TABLE browser_assistance_sessions (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  account_id TEXT REFERENCES connected_accounts(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('greenhouse','lever','ashby','workday','icims','smartrecruiters','oracle-taleo','successfactors','bamboohr','adp','ukg','jobvite','workable','jazzhr','breezyhr','recruitee','teamtailor','pinpoint','rippling','comeet','personio','zoho-recruit','avature','phenom','eightfold','clearcompany','dayforce','paylocity','paycom','careerplug','applicantpro','jobscore','fountain','workstream','hireology','bullhorn','custom')),
  state TEXT NOT NULL CHECK (state IN ('running','paused','interrupted','stopped')),
  headless INTEGER NOT NULL DEFAULT 0 CHECK (headless IN (0,1)),
  attention_type TEXT,
  attention_message TEXT,
  started_at TEXT NOT NULL,
  interrupted_at TEXT,
  instance_id TEXT,
  heartbeat_at TEXT,
  lease_expires_at TEXT,
  updated_at TEXT NOT NULL
);

INSERT INTO browser_assistance_sessions (
  id, application_id, account_id, provider, state, headless, attention_type, attention_message,
  started_at, interrupted_at, instance_id, heartbeat_at, lease_expires_at, updated_at
)
SELECT
  id, application_id, account_id, provider, state, headless, attention_type, attention_message,
  started_at, interrupted_at, instance_id, heartbeat_at, lease_expires_at, updated_at
FROM browser_assistance_sessions_old;

DROP TABLE browser_assistance_sessions_old;

CREATE INDEX browser_assistance_application_idx
  ON browser_assistance_sessions(application_id, account_id, updated_at);
CREATE INDEX browser_assistance_lease_idx
  ON browser_assistance_sessions(state, lease_expires_at);
