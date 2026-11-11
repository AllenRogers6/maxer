CREATE TABLE custom_feeds (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 120),
  feed_url TEXT NOT NULL CHECK(length(feed_url) BETWEEN 1 AND 2048),
  feed_format TEXT NOT NULL CHECK(feed_format IN ('auto','rss','atom','json')),
  permission_basis TEXT NOT NULL CHECK(permission_basis IN ('api_documentation','terms_of_service','partner_agreement','written_authorization')),
  terms_url TEXT NOT NULL CHECK(length(terms_url) BETWEEN 1 AND 2048),
  access_confirmed INTEGER NOT NULL DEFAULT 0 CHECK(access_confirmed IN (0,1)),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  last_checked_at TEXT,
  last_error TEXT,
  last_job_count INTEGER NOT NULL DEFAULT 0 CHECK(last_job_count >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX custom_feeds_url_unique ON custom_feeds(lower(feed_url));
CREATE INDEX custom_feeds_enabled_idx ON custom_feeds(enabled, display_name);

CREATE TABLE custom_feed_job_records (
  id TEXT PRIMARY KEY,
  feed_id TEXT NOT NULL REFERENCES custom_feeds(id) ON DELETE CASCADE,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  source_job_id TEXT NOT NULL,
  source_url TEXT,
  apply_url TEXT,
  retrieved_at TEXT NOT NULL,
  UNIQUE(feed_id, source_job_id)
);
CREATE INDEX custom_feed_job_records_job_idx ON custom_feed_job_records(job_posting_id);
