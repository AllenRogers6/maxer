ALTER TABLE resume_builder_designs
  ADD COLUMN studio_kind TEXT NOT NULL DEFAULT 'resume'
  CHECK(studio_kind IN ('resume', 'cv'));

CREATE INDEX resume_builder_designs_studio_updated_idx
  ON resume_builder_designs(studio_kind, updated_at DESC, name COLLATE NOCASE);
