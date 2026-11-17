CREATE TABLE resume_profile_entries (
  id TEXT PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES resume_profiles(id) ON DELETE CASCADE,
  source_resume_id TEXT REFERENCES resume_documents(id) ON DELETE SET NULL,
  section TEXT NOT NULL CHECK(section IN ('experience','skills','education','certifications','projects','volunteer','awards','languages')),
  entry_type TEXT NOT NULL CHECK(entry_type IN ('experience','experience_bullet','skill','education','certification','project','volunteer','award','language')),
  group_id TEXT,
  sort_order INTEGER NOT NULL CHECK(sort_order >= 0),
  category TEXT,
  title TEXT,
  organization TEXT,
  start_date TEXT,
  end_date TEXT,
  value TEXT NOT NULL,
  source_text TEXT NOT NULL,
  evidence_hash TEXT NOT NULL CHECK(length(evidence_hash) = 64),
  updated_at TEXT NOT NULL
);
CREATE INDEX resume_profile_entries_section_idx ON resume_profile_entries(profile_id, section, sort_order);
CREATE INDEX resume_profile_entries_group_idx ON resume_profile_entries(group_id, sort_order);
