CREATE TABLE custom_feed_health_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id TEXT NOT NULL REFERENCES custom_feeds(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('success','failure')),
  checked_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK(duration_ms >= 0),
  job_count INTEGER NOT NULL DEFAULT 0 CHECK(job_count >= 0),
  detected_format TEXT CHECK(detected_format IS NULL OR detected_format IN ('rss','atom','json')),
  error_message TEXT
);
CREATE INDEX custom_feed_health_history_feed_idx ON custom_feed_health_events(feed_id, id DESC);
