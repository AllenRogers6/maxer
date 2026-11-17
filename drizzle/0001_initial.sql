CREATE TABLE owners (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE preferences (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  location_label TEXT NOT NULL DEFAULT 'Minneapolis–Saint Paul, MN',
  postal_code TEXT,
  radius_miles INTEGER NOT NULL DEFAULT 25 CHECK(radius_miles BETWEEN 1 AND 150),
  employment_types_json TEXT NOT NULL DEFAULT '["fulltime","parttime"]',
  include_remote INTEGER NOT NULL DEFAULT 0 CHECK(include_remote IN (0,1)),
  include_contract INTEGER NOT NULL DEFAULT 0 CHECK(include_contract IN (0,1)),
  minimum_pay_cents INTEGER CHECK(minimum_pay_cents IS NULL OR minimum_pay_cents >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE source_configurations (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('greenhouse','lever')),
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 100),
  identifier TEXT NOT NULL CHECK(length(identifier) BETWEEN 1 AND 100),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL,
  last_success_at TEXT,
  last_error_at TEXT,
  last_error_code TEXT
);

CREATE TABLE job_postings (
  id TEXT PRIMARY KEY,
  canonical_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  employer_name TEXT NOT NULL,
  location_text TEXT,
  employment_type TEXT,
  employment_relationship TEXT,
  work_arrangement TEXT,
  pay_min_cents INTEGER,
  pay_max_cents INTEGER,
  pay_period TEXT,
  currency TEXT,
  description_text TEXT,
  posted_at TEXT,
  status TEXT NOT NULL DEFAULT 'unknown' CHECK(status IN ('active','stale','closed','unknown')),
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_verified_at TEXT
);
CREATE INDEX job_postings_last_seen_idx ON job_postings(last_seen_at);

CREATE TABLE job_source_records (
  id TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  source_configuration_id TEXT NOT NULL REFERENCES source_configurations(id) ON DELETE CASCADE,
  source_job_id TEXT NOT NULL,
  source_url TEXT,
  apply_url TEXT,
  retrieved_at TEXT NOT NULL,
  UNIQUE(source_configuration_id, source_job_id)
);
CREATE INDEX job_source_job_idx ON job_source_records(job_posting_id);

CREATE TABLE job_matches (
  id TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL UNIQUE REFERENCES job_postings(id) ON DELETE CASCADE,
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
  breakdown_json TEXT NOT NULL,
  reasons_json TEXT NOT NULL,
  scoring_version INTEGER NOT NULL DEFAULT 1,
  evaluated_at TEXT NOT NULL
);

CREATE TABLE job_dispositions (
  id TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL UNIQUE REFERENCES job_postings(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK(state IN ('saved','hidden','seen','applied')),
  updated_at TEXT NOT NULL
);

CREATE TABLE applications (
  id TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL UNIQUE REFERENCES job_postings(id),
  status TEXT NOT NULL CHECK(status IN ('saved','preparing','ready','applied','assessment','interview_requested','interview_scheduled','offer','rejected','withdrawn','closed')),
  applied_at TEXT,
  follow_up_at TEXT,
  notes TEXT CHECK(notes IS NULL OR length(notes) <= 5000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE application_status_events (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  note TEXT
);
CREATE INDEX application_events_app_idx ON application_status_events(application_id, occurred_at);

CREATE TABLE search_runs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK(status IN ('running','completed','partial','failed')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  source_count INTEGER NOT NULL DEFAULT 0,
  result_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_created_idx ON audit_events(created_at);

CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0)
);
