ALTER TABLE preferences ADD COLUMN preferred_work_arrangement TEXT NOT NULL DEFAULT 'any' CHECK(preferred_work_arrangement IN ('any', 'remote', 'hybrid', 'onsite'));
