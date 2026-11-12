CREATE TABLE source_request_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_configuration_id TEXT NOT NULL REFERENCES source_configurations(id) ON DELETE CASCADE,
  requested_at TEXT NOT NULL
);
CREATE INDEX source_request_events_window_idx ON source_request_events(source_configuration_id, requested_at);
