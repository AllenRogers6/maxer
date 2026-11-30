CREATE TABLE job_decision_events (
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 80),
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK(decision IN ('interested','apply','pass','revisit')),
  reason TEXT CHECK(reason IS NULL OR length(reason) <= 500),
  created_at TEXT NOT NULL
);
CREATE INDEX job_decision_events_job_created_idx
  ON job_decision_events(job_posting_id, created_at DESC, id DESC);
CREATE INDEX job_decision_events_decision_created_idx
  ON job_decision_events(decision, created_at DESC);
