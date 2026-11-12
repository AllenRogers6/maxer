PRAGMA foreign_keys = OFF;
CREATE TABLE source_configurations_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('greenhouse','lever','jobicy','remoteok','adzuna','usajobs','public_page')),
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
  last_success_at, last_error_at, last_error_code
)
SELECT id, kind, display_name, identifier, enabled, created_at,
  last_success_at, last_error_at, last_error_code
FROM source_configurations;
DROP TABLE source_configurations;
ALTER TABLE source_configurations_new RENAME TO source_configurations;
CREATE INDEX source_request_events_window_idx ON source_request_events(source_configuration_id, requested_at);
PRAGMA foreign_keys = ON;
