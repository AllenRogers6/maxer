CREATE TABLE diagnostic_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('debug','info','warn','error','fatal')),
  scope TEXT NOT NULL,
  event TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  stack TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  trace_id TEXT,
  request_id TEXT,
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms BETWEEN 0 AND 600000)
);
CREATE INDEX diagnostic_events_occurred_idx ON diagnostic_events (occurred_at, id);
CREATE INDEX diagnostic_events_scope_idx ON diagnostic_events (scope, occurred_at, id);
CREATE INDEX diagnostic_events_trace_idx ON diagnostic_events (trace_id);
