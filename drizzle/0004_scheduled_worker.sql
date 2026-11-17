CREATE UNIQUE INDEX source_configuration_identity_unique ON source_configurations(kind, identifier);

CREATE TABLE scheduled_tasks (
  id TEXT PRIMARY KEY,
  task_type TEXT NOT NULL CHECK(task_type = 'search'),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  interval_minutes INTEGER NOT NULL DEFAULT 1440 CHECK(interval_minutes BETWEEN 60 AND 10080),
  next_run_at TEXT,
  lease_owner TEXT,
  lease_expires_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  last_error TEXT,
  last_completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX scheduled_task_due_idx ON scheduled_tasks(enabled, next_run_at);

CREATE TABLE worker_heartbeats (
  worker_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  heartbeat_at TEXT NOT NULL
);
CREATE INDEX worker_heartbeat_time_idx ON worker_heartbeats(heartbeat_at);
