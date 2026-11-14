ALTER TABLE preferences ADD COLUMN recommendation_relevance_weight INTEGER NOT NULL DEFAULT 34 CHECK(recommendation_relevance_weight BETWEEN 0 AND 100);
ALTER TABLE preferences ADD COLUMN recommendation_qualification_weight INTEGER NOT NULL DEFAULT 22 CHECK(recommendation_qualification_weight BETWEEN 0 AND 100);
ALTER TABLE preferences ADD COLUMN recommendation_pay_weight INTEGER NOT NULL DEFAULT 14 CHECK(recommendation_pay_weight BETWEEN 0 AND 100);
ALTER TABLE preferences ADD COLUMN recommendation_commute_weight INTEGER NOT NULL DEFAULT 8 CHECK(recommendation_commute_weight BETWEEN 0 AND 100);
ALTER TABLE preferences ADD COLUMN recommendation_freshness_weight INTEGER NOT NULL DEFAULT 8 CHECK(recommendation_freshness_weight BETWEEN 0 AND 100);
ALTER TABLE preferences ADD COLUMN recommendation_company_weight INTEGER NOT NULL DEFAULT 6 CHECK(recommendation_company_weight BETWEEN 0 AND 100);
ALTER TABLE preferences ADD COLUMN recommendation_quality_weight INTEGER NOT NULL DEFAULT 8 CHECK(recommendation_quality_weight BETWEEN 0 AND 100);
ALTER TABLE preferences ADD COLUMN recommendation_behavior_decay_days INTEGER NOT NULL DEFAULT 180 CHECK(recommendation_behavior_decay_days BETWEEN 30 AND 730);
ALTER TABLE preferences ADD COLUMN recommendation_feedback_decay_days INTEGER NOT NULL DEFAULT 120 CHECK(recommendation_feedback_decay_days BETWEEN 7 AND 730);
ALTER TABLE preferences ADD COLUMN recommendation_max_per_company INTEGER NOT NULL DEFAULT 2 CHECK(recommendation_max_per_company BETWEEN 1 AND 5);
ALTER TABLE preferences ADD COLUMN recommendation_max_per_source INTEGER NOT NULL DEFAULT 3 CHECK(recommendation_max_per_source BETWEEN 1 AND 10);
ALTER TABLE preferences ADD COLUMN recommendation_exploration_strategy TEXT NOT NULL DEFAULT 'balanced' CHECK(recommendation_exploration_strategy IN ('balanced','adjacent-careers','new-employers','skill-expansion'));
ALTER TABLE preferences ADD COLUMN recommendation_semantic_enabled INTEGER NOT NULL DEFAULT 1 CHECK(recommendation_semantic_enabled IN (0,1));
ALTER TABLE preferences ADD COLUMN recommendation_quality_tolerance TEXT NOT NULL DEFAULT 'balanced' CHECK(recommendation_quality_tolerance IN ('strict','balanced','inclusive'));

ALTER TABLE recommendation_events ADD COLUMN session_id TEXT;
ALTER TABLE recommendation_events ADD COLUMN impression_id TEXT;
ALTER TABLE recommendation_events ADD COLUMN feature_vector_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE recommendation_events ADD COLUMN dwell_seconds INTEGER CHECK(dwell_seconds IS NULL OR dwell_seconds BETWEEN 0 AND 86400);
CREATE INDEX recommendation_events_session_idx ON recommendation_events(session_id, section, event_type);
CREATE UNIQUE INDEX recommendation_events_impression_id_unique ON recommendation_events(impression_id) WHERE impression_id IS NOT NULL;

CREATE TABLE recommendation_sessions (
  id TEXT PRIMARY KEY,
  profile_hash TEXT NOT NULL,
  model_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX recommendation_sessions_created_idx ON recommendation_sessions(created_at);

CREATE TABLE recommendation_outcomes (
  id TEXT PRIMARY KEY,
  recommendation_event_id TEXT REFERENCES recommendation_events(id) ON DELETE SET NULL,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  application_id TEXT REFERENCES applications(id) ON DELETE SET NULL,
  outcome_type TEXT NOT NULL CHECK(outcome_type IN ('clicked','saved','applied','assessment','interview_requested','interview_scheduled','offer','rejected','withdrawn','closed','not_interested','low_quality')),
  label INTEGER CHECK(label IS NULL OR label IN (-1,0,1)),
  weight REAL NOT NULL DEFAULT 1 CHECK(weight > 0 AND weight <= 10),
  occurred_at TEXT NOT NULL
);
CREATE INDEX recommendation_outcomes_event_idx ON recommendation_outcomes(recommendation_event_id, occurred_at);
CREATE INDEX recommendation_outcomes_job_idx ON recommendation_outcomes(job_posting_id, occurred_at);
CREATE INDEX recommendation_outcomes_date_idx ON recommendation_outcomes(occurred_at, label);

CREATE TABLE recommendation_signal_state (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  behavior_reset_at TEXT,
  feedback_reset_at TEXT,
  updated_at TEXT NOT NULL
);
INSERT INTO recommendation_signal_state(id, updated_at) VALUES (1, CURRENT_TIMESTAMP);

CREATE TABLE recommendation_tasks (
  id TEXT PRIMARY KEY,
  task_type TEXT NOT NULL CHECK(task_type IN ('onet_sync','quality_batch','job_embedding_batch','profile_embedding','recommendation_precompute','model_training')),
  dedupe_key TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL DEFAULT '{}',
  priority INTEGER NOT NULL DEFAULT 0,
  available_at TEXT NOT NULL,
  lease_owner TEXT,
  lease_expires_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK(max_attempts BETWEEN 1 AND 20),
  last_error TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX recommendation_tasks_due_idx ON recommendation_tasks(completed_at, available_at, priority DESC);
CREATE INDEX recommendation_tasks_lease_idx ON recommendation_tasks(lease_expires_at);

CREATE TABLE recommendation_job_quality (
  job_posting_id TEXT PRIMARY KEY REFERENCES job_postings(id) ON DELETE CASCADE,
  quality_score INTEGER NOT NULL CHECK(quality_score BETWEEN 0 AND 100),
  risk_level TEXT NOT NULL CHECK(risk_level IN ('low','elevated','high','critical')),
  source_assurance TEXT NOT NULL CHECK(source_assurance IN ('platform_host','domain_consistent','unverified','domain_mismatch')),
  signals_json TEXT NOT NULL DEFAULT '[]',
  content_hash TEXT NOT NULL,
  assessed_at TEXT NOT NULL
);
CREATE INDEX recommendation_job_quality_risk_idx ON recommendation_job_quality(risk_level, quality_score);

CREATE TABLE onet_occupations (
  code TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);
CREATE TABLE onet_job_titles (
  normalized_title TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  occupation_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE
);
CREATE INDEX onet_job_titles_code_idx ON onet_job_titles(occupation_code);
CREATE TABLE onet_related_occupations (
  occupation_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE,
  related_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE,
  related_title TEXT NOT NULL,
  relatedness_tier TEXT NOT NULL,
  position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 20),
  PRIMARY KEY(occupation_code, related_code)
);
CREATE INDEX onet_related_reverse_idx ON onet_related_occupations(related_code, occupation_code);

CREATE TABLE recommendation_job_embeddings (
  job_posting_id TEXT PRIMARY KEY REFERENCES job_postings(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  dimensions INTEGER NOT NULL CHECK(dimensions BETWEEN 1 AND 4096),
  embedding BLOB NOT NULL,
  content_hash TEXT NOT NULL,
  embedded_at TEXT NOT NULL
);
CREATE INDEX recommendation_job_embeddings_model_idx ON recommendation_job_embeddings(model_id, embedded_at);

CREATE TABLE recommendation_profile_embeddings (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  model_id TEXT NOT NULL,
  dimensions INTEGER NOT NULL CHECK(dimensions BETWEEN 1 AND 4096),
  embedding BLOB NOT NULL,
  profile_hash TEXT NOT NULL,
  embedded_at TEXT NOT NULL
);

CREATE TABLE recommendation_model_state (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  model_version INTEGER NOT NULL DEFAULT 1,
  coefficients_json TEXT NOT NULL DEFAULT '{}',
  training_samples INTEGER NOT NULL DEFAULT 0,
  positive_samples INTEGER NOT NULL DEFAULT 0,
  negative_samples INTEGER NOT NULL DEFAULT 0,
  evaluation_json TEXT NOT NULL DEFAULT '{}',
  trained_at TEXT,
  updated_at TEXT NOT NULL
);
INSERT INTO recommendation_model_state(id, updated_at) VALUES (1, CURRENT_TIMESTAMP);

CREATE TABLE recommendation_model_evaluations (
  id TEXT PRIMARY KEY,
  model_version INTEGER NOT NULL,
  training_samples INTEGER NOT NULL,
  validation_samples INTEGER NOT NULL,
  metrics_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX recommendation_model_evaluations_date_idx ON recommendation_model_evaluations(created_at);

CREATE TABLE recommendation_cache (
  cache_key TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX recommendation_cache_expiry_idx ON recommendation_cache(expires_at);
