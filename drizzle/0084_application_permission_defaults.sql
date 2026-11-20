ALTER TABLE preferences
ADD COLUMN application_permission_defaults_json TEXT NOT NULL DEFAULT '["open","autofill","screening"]';
