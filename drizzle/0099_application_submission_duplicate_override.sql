ALTER TABLE application_session_items
  ADD COLUMN duplicate_override_confirmed INTEGER NOT NULL DEFAULT 0
  CHECK (duplicate_override_confirmed IN (0, 1));
