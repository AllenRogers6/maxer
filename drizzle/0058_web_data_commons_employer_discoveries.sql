CREATE TABLE employer_board_discoveries (
  domain TEXT PRIMARY KEY CHECK(length(domain) BETWEEN 3 AND 253),
  sample_url TEXT NOT NULL,
  job_posting_records INTEGER NOT NULL DEFAULT 0 CHECK(job_posting_records >= 0),
  samples_json TEXT NOT NULL DEFAULT '[]',
  files_json TEXT NOT NULL DEFAULT '[]',
  source_release TEXT NOT NULL DEFAULT 'wdc-jobposting',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX employer_discovery_rank_idx
  ON employer_board_discoveries(job_posting_records, last_seen_at);
