CREATE TABLE career_workspaces (
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  occupation_code TEXT NOT NULL CHECK(length(occupation_code) = 10),
  completed_task_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(length(completed_task_ids_json) <= 4096),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 2000),
  saved_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(owner_id, occupation_code)
);

CREATE INDEX career_workspaces_owner_saved_idx
  ON career_workspaces(owner_id, saved_at DESC, occupation_code);
