CREATE TABLE source_http_cache (
  cache_key TEXT PRIMARY KEY CHECK(length(cache_key) = 64),
  etag TEXT,
  last_modified TEXT,
  response_body TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX source_http_cache_updated_idx ON source_http_cache(updated_at);
