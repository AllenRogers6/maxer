ALTER TABLE preferences ADD COLUMN progress_equipped_title TEXT
  CHECK(progress_equipped_title IS NULL OR length(progress_equipped_title) BETWEEN 1 AND 80);
ALTER TABLE preferences ADD COLUMN progress_equipped_frame TEXT NOT NULL DEFAULT 'standard'
  CHECK(progress_equipped_frame IN ('standard','bronze','silver','gold','prism','legendary'));
