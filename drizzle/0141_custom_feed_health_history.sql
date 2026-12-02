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

INSERT INTO custom_feed_health_events
  (feed_id, status, checked_at, duration_ms, job_count, detected_format, error_message)
SELECT id,
  CASE WHEN last_error IS NOT NULL AND length(trim(last_error)) > 0 THEN 'failure' ELSE 'success' END,
  last_checked_at,
  0,
  MAX(last_job_count, 0),
  NULL,
  CASE WHEN last_error IS NOT NULL AND length(trim(last_error)) > 0 THEN substr(last_error, 1, 250) ELSE NULL END
FROM custom_feeds
WHERE last_checked_at IS NOT NULL;

DELETE FROM custom_feed_health_events
WHERE id NOT IN (
  SELECT id FROM custom_feed_health_events ORDER BY id DESC LIMIT 12000
);
