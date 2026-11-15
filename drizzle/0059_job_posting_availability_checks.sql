CREATE TABLE job_posting_availability (
  job_posting_id TEXT PRIMARY KEY REFERENCES job_postings(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unknown' CHECK(status IN ('active','closed','unknown')),
  http_status INTEGER,
  failure_streak INTEGER NOT NULL DEFAULT 0 CHECK(failure_streak >= 0),
  last_checked_at TEXT,
  next_check_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX job_posting_availability_due_idx
  ON job_posting_availability(next_check_at, status);
