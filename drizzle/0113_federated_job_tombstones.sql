CREATE TABLE federated_job_tombstones (
  origin_node_id TEXT NOT NULL CHECK(length(origin_node_id) BETWEEN 1 AND 64),
  remote_job_id TEXT NOT NULL CHECK(length(remote_job_id) BETWEEN 1 AND 128),
  removed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL CHECK(expires_at > removed_at),
  PRIMARY KEY(origin_node_id, remote_job_id)
);

CREATE INDEX federated_job_tombstones_expiry_idx
  ON federated_job_tombstones(expires_at);
