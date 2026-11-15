CREATE TABLE source_http_host_limits (
  host TEXT PRIMARY KEY,
  next_request_at TEXT,
  cooldown_until TEXT,
  throttle_streak INTEGER NOT NULL DEFAULT 0 CHECK(throttle_streak >= 0),
  updated_at TEXT NOT NULL
);
CREATE INDEX source_http_host_limits_next_idx
  ON source_http_host_limits(next_request_at, cooldown_until);
