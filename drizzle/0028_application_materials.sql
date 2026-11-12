ALTER TABLE applications ADD COLUMN selected_resume_id TEXT REFERENCES resume_documents(id) ON DELETE SET NULL;
ALTER TABLE applications ADD COLUMN selected_tailoring_id TEXT REFERENCES resume_tailorings(id) ON DELETE SET NULL;
ALTER TABLE applications ADD COLUMN selected_cover_letter_id TEXT REFERENCES cover_letters(id) ON DELETE SET NULL;
ALTER TABLE applications ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]';
CREATE INDEX application_selected_resume_idx ON applications(selected_resume_id);
CREATE INDEX application_selected_tailoring_idx ON applications(selected_tailoring_id);
CREATE INDEX application_selected_cover_letter_idx ON applications(selected_cover_letter_id);
