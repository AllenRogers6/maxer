ALTER TABLE career_workspaces
  ADD COLUMN task_ratings_json TEXT NOT NULL DEFAULT '{}'
  CHECK(length(task_ratings_json) <= 16384);
