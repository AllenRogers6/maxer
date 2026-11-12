CREATE TABLE application_submission_runs (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES application_sessions(id) ON DELETE CASCADE,
  session_item_id TEXT NOT NULL REFERENCES application_session_items(id) ON DELETE CASCADE,
  adapter_id TEXT REFERENCES application_adapters(id) ON DELETE SET NULL,
  approval_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('approved','submitting','submitted','failed','uncertain','manual_required','cancelled')),
  manual_review_confirmed_at TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT,
  result_json TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(application_id, approval_hash)
);
CREATE UNIQUE INDEX application_submission_active_unique ON application_submission_runs(application_id)
  WHERE status IN ('approved','submitting','submitted','uncertain');
DROP INDEX application_session_active_application_idx;
CREATE UNIQUE INDEX application_session_active_application_idx ON application_session_items(application_id)
  WHERE status IN ('queued','preparing','ready','awaiting_approval','submitting','needs_user','paused');
CREATE INDEX application_submission_history_idx ON application_submission_runs(application_id, created_at);
CREATE INDEX application_submission_platform_rate_idx ON application_submission_runs(adapter_id, created_at, status);

UPDATE application_session_items
SET status = 'needs_user',
    last_error = 'Submission was in progress during migration. Verify its outcome manually before retrying.',
    updated_at = CURRENT_TIMESTAMP
WHERE status = 'submitting';
UPDATE application_sessions
SET status = 'paused', pause_reason = 'A previous submission outcome needs manual verification', updated_at = CURRENT_TIMESTAMP
WHERE id IN (SELECT session_id FROM application_session_items WHERE status = 'needs_user');
