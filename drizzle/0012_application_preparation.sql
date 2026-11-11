ALTER TABLE applications ADD COLUMN preparation_checklist_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE applications ADD COLUMN final_reviewed_at TEXT;
