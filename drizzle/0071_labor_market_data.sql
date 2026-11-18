ALTER TABLE preferences ADD COLUMN market_data_refresh_hours INTEGER NOT NULL DEFAULT 24
  CHECK (market_data_refresh_hours IN (6, 12, 24, 168, 720));

CREATE TABLE labor_market_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  snapshot_json TEXT,
  fetched_at TEXT,
  next_refresh_at TEXT NOT NULL,
  refresh_lease_expires_at TEXT,
  last_error TEXT
);
