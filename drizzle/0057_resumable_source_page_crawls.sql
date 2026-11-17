ALTER TABLE source_crawl_state ADD COLUMN cursor_json TEXT;

CREATE TABLE source_crawl_checkpoint_jobs (
  source_configuration_id TEXT NOT NULL REFERENCES source_configurations(id) ON DELETE CASCADE,
  source_job_id TEXT NOT NULL,
  job_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source_configuration_id, source_job_id)
);
CREATE INDEX source_crawl_checkpoint_updated_idx
  ON source_crawl_checkpoint_jobs(source_configuration_id, updated_at);
