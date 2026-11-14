ALTER TABLE preferences ADD COLUMN soft_required_keywords_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN soft_excluded_keywords_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN allowed_companies_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN preferred_companies_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN blocked_companies_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN preferred_industries_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN preferred_shifts_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN max_commute_minutes INTEGER NOT NULL DEFAULT 45 CHECK(max_commute_minutes BETWEEN 5 AND 180);
