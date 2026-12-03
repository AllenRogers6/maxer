CREATE TABLE resume_profile_skill_assessments (
  skill_entry_id TEXT PRIMARY KEY NOT NULL REFERENCES resume_profile_entries(id) ON DELETE CASCADE,
  proficiency_level TEXT NOT NULL
    CHECK (proficiency_level IN ('foundational', 'working', 'proficient', 'advanced')),
  confirmed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX resume_profile_skill_assessments_confirmed_idx
  ON resume_profile_skill_assessments(confirmed_at);

CREATE TABLE resume_profile_skill_evidence (
  id TEXT PRIMARY KEY NOT NULL,
  skill_entry_id TEXT NOT NULL REFERENCES resume_profile_entries(id) ON DELETE CASCADE,
  evidence_entry_id TEXT NOT NULL REFERENCES resume_profile_entries(id) ON DELETE CASCADE,
  confirmed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (skill_entry_id <> evidence_entry_id),
  UNIQUE (skill_entry_id, evidence_entry_id)
);

CREATE INDEX resume_profile_skill_evidence_source_idx
  ON resume_profile_skill_evidence(evidence_entry_id);
