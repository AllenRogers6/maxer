CREATE TABLE resume_profiles (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  source_resume_id TEXT REFERENCES resume_documents(id) ON DELETE SET NULL,
  profile_json TEXT NOT NULL,
  confirmed_at TEXT NOT NULL
);
CREATE INDEX resume_profile_confirmed_idx ON resume_profiles(confirmed_at);
