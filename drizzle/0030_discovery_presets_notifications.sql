ALTER TABLE preferences ADD COLUMN browser_notifications_enabled INTEGER NOT NULL DEFAULT 0 CHECK(browser_notifications_enabled IN (0,1));
ALTER TABLE preferences ADD COLUMN email_notifications_enabled INTEGER NOT NULL DEFAULT 0 CHECK(email_notifications_enabled IN (0,1));
ALTER TABLE preferences ADD COLUMN notification_email TEXT;
ALTER TABLE preferences ADD COLUMN notify_new_jobs INTEGER NOT NULL DEFAULT 1 CHECK(notify_new_jobs IN (0,1));
ALTER TABLE preferences ADD COLUMN notify_action_required INTEGER NOT NULL DEFAULT 1 CHECK(notify_action_required IN (0,1));

CREATE TABLE search_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  preferences_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX search_presets_name_unique ON search_presets(lower(name));
CREATE INDEX search_presets_updated_idx ON search_presets(updated_at DESC);

CREATE TABLE search_activity (
  id TEXT PRIMARY KEY,
  search_query TEXT NOT NULL DEFAULT '',
  location_label TEXT NOT NULL DEFAULT '',
  filters_json TEXT NOT NULL DEFAULT '{}',
  result_count INTEGER NOT NULL DEFAULT 0 CHECK(result_count >= 0),
  created_at TEXT NOT NULL
);
CREATE INDEX search_activity_pattern_idx ON search_activity(created_at DESC, search_query);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('new_jobs','action_required','system')),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 1000),
  href TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  read_at TEXT,
  email_sent_at TEXT,
  email_attempted_at TEXT,
  email_attempts INTEGER NOT NULL DEFAULT 0 CHECK(email_attempts BETWEEN 0 AND 3),
  email_error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX notifications_created_idx ON notifications(created_at DESC);
CREATE INDEX notifications_email_idx ON notifications(email_sent_at, email_attempts, created_at);
