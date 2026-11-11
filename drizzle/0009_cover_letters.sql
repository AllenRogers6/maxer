CREATE TABLE cover_letters (
  id TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  source_profile_json TEXT NOT NULL,
  job_snapshot_json TEXT NOT NULL,
  content_json TEXT NOT NULL,
  analysis_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','confirmed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX cover_letters_job_idx ON cover_letters(job_posting_id, created_at);
CREATE INDEX cover_letters_status_idx ON cover_letters(status, updated_at);
