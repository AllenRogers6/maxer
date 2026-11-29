ALTER TABLE applications
  ADD COLUMN interview_preparation_json TEXT NOT NULL DEFAULT '{}';
