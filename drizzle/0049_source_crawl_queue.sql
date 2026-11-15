CREATE TABLE source_crawl_state (
  source_configuration_id TEXT PRIMARY KEY REFERENCES source_configurations(id) ON DELETE CASCADE,
  crawl_tier TEXT NOT NULL DEFAULT 'active' CHECK(crawl_tier IN ('hot','active','cold')),
  next_crawl_at TEXT NOT NULL,
  consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK(consecutive_failures >= 0),
  zero_job_streak INTEGER NOT NULL DEFAULT 0 CHECK(zero_job_streak >= 0),
  last_attempt_at TEXT,
  last_succeeded_at TEXT,
  last_job_count INTEGER NOT NULL DEFAULT 0 CHECK(last_job_count >= 0),
  lease_owner TEXT,
  lease_expires_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX source_crawl_due_idx ON source_crawl_state(next_crawl_at, crawl_tier);
CREATE TABLE source_crawl_control (
  id TEXT PRIMARY KEY CHECK(id = 'primary'),
  next_start_at TEXT,
  lease_owner TEXT,
  lease_expires_at TEXT,
  updated_at TEXT NOT NULL
);
INSERT INTO source_crawl_control (id, updated_at) VALUES ('primary', CURRENT_TIMESTAMP);
