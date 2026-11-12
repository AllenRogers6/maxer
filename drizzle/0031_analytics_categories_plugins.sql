CREATE TABLE analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL CHECK(event_type IN ('job_view','job_saved','job_application_created','job_apply_opened')),
  job_posting_id TEXT REFERENCES job_postings(id) ON DELETE SET NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX analytics_events_type_date_idx ON analytics_events(event_type, created_at DESC);
CREATE INDEX analytics_events_job_idx ON analytics_events(job_posting_id, created_at DESC);

CREATE TABLE job_categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
  color TEXT NOT NULL DEFAULT '#0D9488' CHECK(length(color) = 7),
  is_builtin INTEGER NOT NULL DEFAULT 0 CHECK(is_builtin IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX job_categories_name_idx ON job_categories(name COLLATE NOCASE);

CREATE TABLE job_category_assignments (
  id TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES job_categories(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK(source IN ('system','user','plugin')),
  confidence INTEGER NOT NULL DEFAULT 100 CHECK(confidence BETWEEN 0 AND 100),
  created_at TEXT NOT NULL,
  UNIQUE(job_posting_id, category_id)
);
CREATE INDEX job_category_assignments_category_idx ON job_category_assignments(category_id, job_posting_id);
CREATE INDEX job_category_assignments_job_idx ON job_category_assignments(job_posting_id, source);

CREATE TABLE user_plugins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  version TEXT NOT NULL CHECK(length(version) BETWEEN 1 AND 32),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  rules_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX user_plugins_name_unique ON user_plugins(lower(name));
CREATE INDEX user_plugins_enabled_idx ON user_plugins(enabled, updated_at DESC);
