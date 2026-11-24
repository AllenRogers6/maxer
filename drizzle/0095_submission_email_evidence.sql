CREATE TABLE application_submission_email_evidence (
  id TEXT PRIMARY KEY,
  submission_run_id TEXT NOT NULL REFERENCES application_submission_runs(id) ON DELETE CASCADE,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  mailbox_key TEXT NOT NULL,
  message_uid TEXT NOT NULL,
  message_id TEXT,
  content_hash TEXT NOT NULL CHECK(length(content_hash) = 64),
  sender_domain TEXT NOT NULL CHECK(length(sender_domain) BETWEEN 1 AND 253),
  subject TEXT NOT NULL CHECK(length(subject) <= 240),
  message_date TEXT NOT NULL,
  matched_signals_json TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  UNIQUE(submission_run_id, content_hash)
);
CREATE INDEX application_submission_email_evidence_application_idx
  ON application_submission_email_evidence(application_id, message_date);
