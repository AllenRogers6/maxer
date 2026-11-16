CREATE TABLE job_posting_dedup_signatures (
  job_posting_id TEXT PRIMARY KEY REFERENCES job_postings(id) ON DELETE CASCADE,
  employer_key TEXT NOT NULL,
  title_key TEXT NOT NULL,
  location_key TEXT NOT NULL DEFAULT '',
  title_tokens_json TEXT NOT NULL DEFAULT '[]',
  description_tokens_json TEXT NOT NULL DEFAULT '[]',
  description_hash TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX job_posting_dedup_lookup_idx
  ON job_posting_dedup_signatures(employer_key, location_key, updated_at);
