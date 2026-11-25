CREATE TABLE federated_job_sources (
  origin_node_id TEXT NOT NULL,
  remote_job_id TEXT NOT NULL,
  source_key TEXT NOT NULL CHECK(length(source_key) = 64),
  PRIMARY KEY(origin_node_id, remote_job_id, source_key),
  FOREIGN KEY(origin_node_id, remote_job_id)
    REFERENCES federated_job_records(origin_node_id, remote_job_id)
    ON DELETE CASCADE
);

CREATE INDEX federated_job_sources_key_idx
  ON federated_job_sources(origin_node_id, source_key, remote_job_id);

CREATE TABLE federated_source_tombstones (
  origin_node_id TEXT NOT NULL CHECK(length(origin_node_id) BETWEEN 1 AND 64),
  source_key TEXT NOT NULL CHECK(length(source_key) = 64),
  removed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL CHECK(expires_at > removed_at),
  PRIMARY KEY(origin_node_id, source_key)
);

CREATE INDEX federated_source_tombstones_expiry_idx
  ON federated_source_tombstones(expires_at);
