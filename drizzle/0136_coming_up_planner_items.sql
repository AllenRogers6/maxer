CREATE TABLE coming_up_items (
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 80),
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('learning_task','personal_event')),
  title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 1200),
  scheduled_at TEXT NOT NULL,
  ends_at TEXT,
  occupation_code TEXT,
  career_task_id TEXT,
  completed_at TEXT,
  reminded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(ends_at IS NULL OR ends_at >= scheduled_at),
  CHECK(career_task_id IS NULL OR career_task_id IN ('requirements','reality-check','foundation','practice','evidence','costs','entry-route')),
  CHECK((occupation_code IS NULL AND career_task_id IS NULL) OR (occupation_code IS NOT NULL AND career_task_id IS NOT NULL)),
  CHECK(career_task_id IS NULL OR kind = 'learning_task'),
  FOREIGN KEY(owner_id, occupation_code) REFERENCES career_workspaces(owner_id, occupation_code) ON DELETE CASCADE
);
CREATE UNIQUE INDEX coming_up_items_owner_career_task_unique
  ON coming_up_items(owner_id, occupation_code, career_task_id);
CREATE INDEX coming_up_items_owner_schedule_idx
  ON coming_up_items(owner_id, scheduled_at, completed_at);
