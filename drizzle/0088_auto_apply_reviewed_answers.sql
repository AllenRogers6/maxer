ALTER TABLE preferences ADD COLUMN auto_use_reviewed_application_answers INTEGER NOT NULL DEFAULT 0 CHECK (auto_use_reviewed_application_answers IN (0, 1));
