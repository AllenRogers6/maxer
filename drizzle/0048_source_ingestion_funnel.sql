ALTER TABLE source_health_events ADD COLUMN jobs_parsed INTEGER NOT NULL DEFAULT 0 CHECK(jobs_parsed >= 0);
ALTER TABLE source_health_events ADD COLUMN jobs_stored INTEGER NOT NULL DEFAULT 0 CHECK(jobs_stored >= 0);
ALTER TABLE source_health_events ADD COLUMN jobs_deduplicated INTEGER NOT NULL DEFAULT 0 CHECK(jobs_deduplicated >= 0);
ALTER TABLE source_health_events ADD COLUMN jobs_excluded INTEGER NOT NULL DEFAULT 0 CHECK(jobs_excluded >= 0);
ALTER TABLE source_health_events ADD COLUMN rejected_jobs INTEGER NOT NULL DEFAULT 0 CHECK(rejected_jobs >= 0);
ALTER TABLE source_health_events ADD COLUMN exclusion_reasons_json TEXT NOT NULL DEFAULT '{}';
