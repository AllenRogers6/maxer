ALTER TABLE user_plugins ADD COLUMN source_code TEXT NOT NULL DEFAULT '';
ALTER TABLE user_plugins ADD COLUMN permissions_json TEXT NOT NULL DEFAULT '[]';
