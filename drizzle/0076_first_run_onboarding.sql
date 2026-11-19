ALTER TABLE preferences ADD COLUMN onboarding_completed_at TEXT;
UPDATE preferences SET onboarding_completed_at = updated_at WHERE id = 1 AND EXISTS (SELECT 1 FROM owners WHERE id = 1);
