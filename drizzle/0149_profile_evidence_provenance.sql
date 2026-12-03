ALTER TABLE resume_profile_entries
  ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual'
  CHECK (origin IN ('resume_import', 'manual'));

ALTER TABLE resume_profile_entries
  ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'confirmed'
  CHECK (verification_status IN ('confirmed', 'updated_after_confirmation'));

ALTER TABLE resume_profile_entries
  ADD COLUMN confirmed_at TEXT NOT NULL DEFAULT '';

UPDATE resume_profile_entries
SET
  origin = CASE WHEN source_resume_id IS NOT NULL THEN 'resume_import' ELSE 'manual' END,
  confirmed_at = COALESCE(
    (SELECT confirmed_at FROM resume_profiles WHERE id = resume_profile_entries.profile_id),
    updated_at
  );

CREATE INDEX resume_profile_entries_provenance_idx
  ON resume_profile_entries(profile_id, origin, verification_status);
