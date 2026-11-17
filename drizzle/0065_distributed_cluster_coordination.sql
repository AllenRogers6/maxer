CREATE TABLE cluster_nodes (
  node_id TEXT PRIMARY KEY CHECK(length(node_id) BETWEEN 1 AND 64),
  node_url TEXT NOT NULL CHECK(length(node_url) BETWEEN 8 AND 512),
  capacity INTEGER NOT NULL DEFAULT 1 CHECK(capacity BETWEEN 1 AND 100),
  last_heartbeat_at TEXT NOT NULL,
  health_status TEXT NOT NULL DEFAULT 'active' CHECK(health_status IN ('active','stale')),
  updated_at TEXT NOT NULL
);

CREATE INDEX cluster_nodes_heartbeat_idx
  ON cluster_nodes(last_heartbeat_at, health_status);

CREATE TABLE cluster_node_sources (
  node_id TEXT NOT NULL REFERENCES cluster_nodes(node_id) ON DELETE CASCADE,
  source_key TEXT NOT NULL CHECK(length(source_key) = 64),
  source_kind TEXT NOT NULL CHECK(length(source_kind) BETWEEN 1 AND 50),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY(node_id, source_key)
);

CREATE INDEX cluster_node_sources_lookup_idx
  ON cluster_node_sources(source_key, enabled, node_id);

CREATE TABLE cluster_source_assignments (
  source_key TEXT PRIMARY KEY CHECK(length(source_key) = 64),
  owner_node_id TEXT NOT NULL REFERENCES cluster_nodes(node_id) ON DELETE RESTRICT,
  generation INTEGER NOT NULL DEFAULT 1 CHECK(generation > 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE cluster_source_leases (
  source_key TEXT PRIMARY KEY REFERENCES cluster_source_assignments(source_key) ON DELETE CASCADE,
  node_id TEXT NOT NULL REFERENCES cluster_nodes(node_id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL,
  lease_token TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK(generation > 0),
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX cluster_source_leases_expiry_idx
  ON cluster_source_leases(expires_at);

CREATE TABLE federated_job_records (
  origin_node_id TEXT NOT NULL,
  remote_job_id TEXT NOT NULL,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  source_url TEXT,
  apply_url TEXT,
  source_names TEXT NOT NULL DEFAULT '',
  last_synced_at TEXT NOT NULL,
  PRIMARY KEY(origin_node_id, remote_job_id)
);

CREATE INDEX federated_job_records_posting_idx
  ON federated_job_records(job_posting_id, last_synced_at);

CREATE INDEX federated_job_records_synced_idx
  ON federated_job_records(last_synced_at);

CREATE TABLE cluster_request_nonces (
  nonce TEXT PRIMARY KEY CHECK(length(nonce) = 36),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX cluster_request_nonces_expiry_idx
  ON cluster_request_nonces(expires_at);
