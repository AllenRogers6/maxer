ALTER TABLE preferences ADD COLUMN progress_reminders_enabled INTEGER NOT NULL DEFAULT 0
  CHECK(progress_reminders_enabled IN (0,1));
ALTER TABLE preferences ADD COLUMN progress_reminder_frequency TEXT NOT NULL DEFAULT 'weekly'
  CHECK(progress_reminder_frequency IN ('daily','weekly','monthly'));
ALTER TABLE preferences ADD COLUMN progress_reminder_time TEXT NOT NULL DEFAULT '18:00'
  CHECK(progress_reminder_time GLOB '[0-2][0-9]:[0-5][0-9]');
ALTER TABLE preferences ADD COLUMN progress_reminder_timezone TEXT NOT NULL DEFAULT 'America/Chicago';
ALTER TABLE preferences ADD COLUMN progress_reminder_last_key TEXT;

CREATE TABLE progress_events (
  id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE CHECK(length(event_key) BETWEEN 1 AND 240),
  event_type TEXT NOT NULL CHECK(event_type IN ('job_saved','application_created','application_applied','interview','offer','resume_tailored','cover_letter_created','achievement_bonus','goal_bonus')),
  points INTEGER NOT NULL CHECK(points BETWEEN 0 AND 100000),
  created_at TEXT NOT NULL
);
CREATE INDEX progress_events_created_idx ON progress_events(created_at DESC);
CREATE INDEX progress_events_type_date_idx ON progress_events(event_type, created_at);

CREATE TABLE progress_achievements (
  achievement_id TEXT PRIMARY KEY CHECK(length(achievement_id) BETWEEN 1 AND 80),
  unlocked_at TEXT NOT NULL
);

CREATE TABLE progress_goals (
  period TEXT NOT NULL CHECK(period IN ('weekly','monthly','yearly')),
  metric TEXT NOT NULL CHECK(metric IN ('applications','saved_jobs','documents_created')),
  target INTEGER NOT NULL CHECK(target BETWEEN 0 AND 1000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(period, metric)
);

CREATE TABLE progress_goal_completions (
  completion_key TEXT PRIMARY KEY,
  period TEXT NOT NULL CHECK(period IN ('weekly','monthly','yearly')),
  metric TEXT NOT NULL CHECK(metric IN ('applications','saved_jobs','documents_created')),
  period_start TEXT NOT NULL,
  completed_at TEXT NOT NULL
);
CREATE INDEX progress_goal_completions_period_idx ON progress_goal_completions(period, period_start);

INSERT INTO progress_goals (period, metric, target, created_at, updated_at) VALUES
  ('weekly','applications',3,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('weekly','saved_jobs',5,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('weekly','documents_created',1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('monthly','applications',12,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('monthly','saved_jobs',20,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('monthly','documents_created',4,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('yearly','applications',120,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('yearly','saved_jobs',240,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('yearly','documents_created',48,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))), 'application-created:' || id, 'application_created', 10, created_at FROM applications;

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))), 'application-applied:' || id, 'application_applied', 50, applied_at
FROM applications WHERE applied_at IS NOT NULL;

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))), 'application-interview:' || application_id, 'interview', 80, MIN(occurred_at)
FROM application_status_events
WHERE to_status IN ('interview_requested','interview_scheduled')
GROUP BY application_id;

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))), 'application-offer:' || application_id, 'offer', 200, MIN(occurred_at)
FROM application_status_events WHERE to_status = 'offer' GROUP BY application_id;

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))), 'resume-tailored-job:' || job_posting_id, 'resume_tailored', 15, MIN(created_at)
FROM resume_tailorings GROUP BY job_posting_id;

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))), 'cover-letter-job:' || job_posting_id, 'cover_letter_created', 10, MIN(created_at)
FROM cover_letters GROUP BY job_posting_id;

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))), 'job-saved:' || job_posting_id, 'job_saved', 8, MIN(created_at)
FROM analytics_events WHERE event_type = 'job_saved' AND job_posting_id IS NOT NULL GROUP BY job_posting_id;

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))), 'job-saved:' || job_posting_id, 'job_saved', 8, updated_at
FROM job_dispositions WHERE state = 'saved';

INSERT OR IGNORE INTO progress_events (id, event_key, event_type, points, created_at)
SELECT lower(hex(randomblob(16))),
  CASE WHEN a.id IS NOT NULL THEN 'application-applied:' || a.id ELSE 'job-applied:' || d.job_posting_id END,
  'application_applied', 50, d.updated_at
FROM job_dispositions d LEFT JOIN applications a ON a.job_posting_id = d.job_posting_id
WHERE d.state = 'applied';
