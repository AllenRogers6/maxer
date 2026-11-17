CREATE TABLE source_configurations_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('greenhouse','lever','jobicy','remoteok','adzuna','usajobs')),
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 100),
  identifier TEXT NOT NULL CHECK(length(identifier) BETWEEN 1 AND 100),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL,
  last_success_at TEXT,
  last_error_at TEXT,
  last_error_code TEXT
);
INSERT INTO source_configurations_new (id, kind, display_name, identifier, enabled, created_at, last_success_at, last_error_at, last_error_code)
SELECT id, kind, display_name, identifier, enabled, created_at, last_success_at, last_error_at, last_error_code
FROM source_configurations;
DROP TABLE source_configurations;
ALTER TABLE source_configurations_new RENAME TO source_configurations;
INSERT OR IGNORE INTO source_configurations (id, kind, display_name, identifier, enabled, created_at)
VALUES
  ('builtin-jobicy', 'jobicy', 'Jobicy', 'usa', 1, '2026-11-11T00:00:00.000Z'),
  ('builtin-remoteok', 'remoteok', 'Remote OK', 'global', 1, '2026-11-11T00:00:00.000Z');
