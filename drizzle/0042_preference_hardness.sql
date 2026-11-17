ALTER TABLE preferences ADD COLUMN minimum_pay_hard INTEGER NOT NULL DEFAULT 1 CHECK(minimum_pay_hard IN (0,1));
ALTER TABLE preferences ADD COLUMN max_posting_age_hard INTEGER NOT NULL DEFAULT 1 CHECK(max_posting_age_hard IN (0,1));
ALTER TABLE preferences ADD COLUMN max_commute_hard INTEGER NOT NULL DEFAULT 0 CHECK(max_commute_hard IN (0,1));
ALTER TABLE preferences ADD COLUMN work_arrangement_hard INTEGER NOT NULL DEFAULT 0 CHECK(work_arrangement_hard IN (0,1));
ALTER TABLE preferences ADD COLUMN preferred_industries_hard INTEGER NOT NULL DEFAULT 0 CHECK(preferred_industries_hard IN (0,1));
ALTER TABLE preferences ADD COLUMN preferred_shifts_hard INTEGER NOT NULL DEFAULT 0 CHECK(preferred_shifts_hard IN (0,1));
