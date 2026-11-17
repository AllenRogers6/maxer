CREATE TABLE employer_board_verifications (
  directory_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  identifier TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('live','empty','unreachable')),
  open_jobs INTEGER CHECK(open_jobs IS NULL OR open_jobs >= 0),
  last_attempted_at TEXT NOT NULL,
  last_verified_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX employer_board_verifications_freshness_idx
  ON employer_board_verifications(last_verified_at, last_attempted_at);
