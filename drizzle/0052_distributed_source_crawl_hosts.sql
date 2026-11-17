ALTER TABLE source_crawl_state
  ADD COLUMN crawl_host TEXT NOT NULL DEFAULT '';

CREATE INDEX source_crawl_host_lease_idx
  ON source_crawl_state(crawl_host, lease_expires_at, next_crawl_at);

CREATE TABLE source_crawl_host_state (
  crawl_host TEXT PRIMARY KEY,
  next_start_at TEXT,
  updated_at TEXT NOT NULL
);
