CREATE TABLE source_health_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_configuration_id TEXT NOT NULL REFERENCES source_configurations(id) ON DELETE CASCADE,
  search_run_id TEXT REFERENCES search_runs(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK(status IN ('success','failure')),
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL CHECK(duration_ms >= 0),
  jobs_returned INTEGER NOT NULL DEFAULT 0 CHECK(jobs_returned >= 0),
  error_code TEXT,
  error_message TEXT
);
CREATE INDEX source_health_history_source_idx ON source_health_events(source_configuration_id, id DESC);
CREATE INDEX source_health_history_run_idx ON source_health_events(search_run_id);