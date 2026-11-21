ALTER TABLE application_session_items ADD COLUMN checkpoint_step INTEGER NOT NULL DEFAULT 0
  CHECK (checkpoint_step BETWEEN 0 AND 10000);
ALTER TABLE application_session_items ADD COLUMN checkpoint_answer_hash TEXT
  CHECK (checkpoint_answer_hash IS NULL OR length(checkpoint_answer_hash) = 64);
