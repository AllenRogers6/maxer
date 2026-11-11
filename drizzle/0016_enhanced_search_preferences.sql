ALTER TABLE preferences ADD COLUMN search_query TEXT NOT NULL DEFAULT '';
ALTER TABLE preferences ADD COLUMN target_titles_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN required_keywords_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN preferred_keywords_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN excluded_keywords_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE preferences ADD COLUMN max_posting_age_days INTEGER CHECK(max_posting_age_days IS NULL OR max_posting_age_days BETWEEN 1 AND 365);
