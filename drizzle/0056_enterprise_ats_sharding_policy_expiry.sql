CREATE TABLE source_configurations_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN (
    'greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday',
    'smartrecruiters','workable','personio','jobicy','remoteok','adzuna',
    'usajobs','careeronestop','jooble','bamboohr','jazzhr','rippling',
    'paylocity','ukg','oracle_recruiting','successfactors','icims','neogov','public_page'
  )),
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 100),
  identifier TEXT NOT NULL CHECK(length(identifier) BETWEEN 1 AND 2048),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL,
  last_success_at TEXT,
  last_error_at TEXT,
  last_error_code TEXT,
  last_tested_at TEXT,
  last_test_error TEXT
);
INSERT INTO source_configurations_new (
  id, kind, display_name, identifier, enabled, created_at,
  last_success_at, last_error_at, last_error_code, last_tested_at, last_test_error
)
SELECT id, kind, display_name, identifier, enabled, created_at,
  last_success_at, last_error_at, last_error_code, last_tested_at, last_test_error
FROM source_configurations;
DROP TABLE source_configurations;
ALTER TABLE source_configurations_new RENAME TO source_configurations;

ALTER TABLE source_access_policies ADD COLUMN approval_expires_at TEXT;
ALTER TABLE source_access_policies ADD COLUMN robots_checked_at TEXT;
ALTER TABLE source_access_policies ADD COLUMN robots_status TEXT;
ALTER TABLE source_access_policies ADD COLUMN robots_evidence_hash TEXT;
UPDATE source_access_policies
SET approval_expires_at = datetime(COALESCE(reviewed_at, updated_at, created_at), '+90 days')
WHERE status = 'approved' AND approval_expires_at IS NULL;

ALTER TABLE source_crawl_state ADD COLUMN crawl_shard INTEGER NOT NULL DEFAULT 0;
