ALTER TABLE source_health_events ADD COLUMN jobs_discovered INTEGER NOT NULL DEFAULT 0 CHECK(jobs_discovered >= 0);
ALTER TABLE source_health_events ADD COLUMN jobs_fetched INTEGER NOT NULL DEFAULT 0 CHECK(jobs_fetched >= 0);
UPDATE source_health_events SET jobs_discovered = jobs_returned, jobs_fetched = jobs_parsed + rejected_jobs WHERE jobs_discovered = 0 AND jobs_fetched = 0;
