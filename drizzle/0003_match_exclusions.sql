ALTER TABLE job_matches ADD COLUMN excluded INTEGER NOT NULL DEFAULT 0 CHECK(excluded IN (0,1));
ALTER TABLE job_matches ADD COLUMN exclusion_reason TEXT;
CREATE INDEX job_matches_visibility_score_idx ON job_matches(excluded, score);
