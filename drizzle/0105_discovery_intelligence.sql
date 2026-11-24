ALTER TABLE job_postings ADD COLUMN valid_through TEXT;
ALTER TABLE job_postings ADD COLUMN repost_count INTEGER NOT NULL DEFAULT 0 CHECK(repost_count >= 0);
ALTER TABLE job_postings ADD COLUMN remote_region TEXT;
ALTER TABLE job_postings ADD COLUMN location_latitude REAL;
ALTER TABLE job_postings ADD COLUMN location_longitude REAL;
ALTER TABLE job_postings ADD COLUMN likely_stale INTEGER NOT NULL DEFAULT 0 CHECK(likely_stale IN (0,1));
ALTER TABLE preferences ADD COLUMN remote_region_preference TEXT NOT NULL DEFAULT 'any' CHECK(remote_region_preference IN ('any','us-only'));
ALTER TABLE preferences ADD COLUMN last_discovery_visit_at TEXT;
ALTER TABLE job_dispositions ADD COLUMN reason TEXT;
CREATE INDEX job_postings_valid_through_idx ON job_postings(valid_through);
CREATE INDEX job_postings_likely_stale_idx ON job_postings(likely_stale, status);
CREATE TABLE job_repost_events (
  id TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  source_configuration_id TEXT REFERENCES source_configurations(id) ON DELETE SET NULL,
  source_job_id TEXT NOT NULL,
  previous_posted_at TEXT,
  posted_at TEXT,
  content_hash TEXT,
  detected_at TEXT NOT NULL,
  UNIQUE(job_posting_id, source_configuration_id, source_job_id, posted_at)
);
CREATE INDEX job_repost_events_job_idx ON job_repost_events(job_posting_id, detected_at);
CREATE TABLE job_identity_clusters (
  cluster_key TEXT PRIMARY KEY,
  canonical_job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  member_count INTEGER NOT NULL DEFAULT 1 CHECK(member_count >= 1),
  employer_ats_source_id TEXT REFERENCES source_configurations(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX job_identity_clusters_canonical_idx ON job_identity_clusters(canonical_job_posting_id);
ALTER TABLE job_postings ADD COLUMN location_geocoded_at TEXT;
ALTER TABLE job_identity_clusters ADD COLUMN canonical_source_priority INTEGER NOT NULL DEFAULT 100 CHECK(canonical_source_priority >= 0);

CREATE TABLE job_identity_cluster_members (
  job_posting_id TEXT PRIMARY KEY REFERENCES job_postings(id) ON DELETE CASCADE,
  cluster_key TEXT NOT NULL REFERENCES job_identity_clusters(cluster_key) ON DELETE CASCADE,
  source_configuration_id TEXT REFERENCES source_configurations(id) ON DELETE SET NULL,
  source_priority INTEGER NOT NULL DEFAULT 100 CHECK(source_priority >= 0),
  updated_at TEXT NOT NULL
);
CREATE INDEX job_identity_cluster_members_cluster_idx
ON job_identity_cluster_members(cluster_key, source_priority);

UPDATE recommendation_model_state
SET model_version = model_version + 1,
  coefficients_json = '{}',
  training_samples = 0,
  positive_samples = 0,
  negative_samples = 0,
  evaluation_json = '{}',
  trained_at = NULL,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 1;
DELETE FROM recommendation_cache;

ALTER TABLE source_http_cache ADD COLUMN content_type TEXT;
