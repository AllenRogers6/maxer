CREATE INDEX IF NOT EXISTS job_source_job_recent_idx
  ON job_source_records(job_posting_id, retrieved_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS custom_feed_job_recent_idx
  ON custom_feed_job_records(job_posting_id, retrieved_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS federated_job_records_posting_recent_idx
  ON federated_job_records(job_posting_id, last_synced_at DESC, origin_node_id, remote_job_id);
