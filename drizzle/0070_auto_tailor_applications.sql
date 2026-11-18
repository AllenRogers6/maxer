ALTER TABLE preferences ADD COLUMN auto_tailor_applications INTEGER NOT NULL DEFAULT 0
  CHECK(auto_tailor_applications IN (0, 1));
