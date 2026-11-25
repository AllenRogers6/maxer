ALTER TABLE preferences ADD COLUMN last_application_resume_choice TEXT;
ALTER TABLE preferences ADD COLUMN last_application_template TEXT NOT NULL DEFAULT 'ats'
  CHECK (last_application_template IN ('ats','modern','compact','executive'));
ALTER TABLE preferences ADD COLUMN application_queue_max_concurrency INTEGER NOT NULL DEFAULT 1
  CHECK (application_queue_max_concurrency BETWEEN 1 AND 2);
ALTER TABLE preferences ADD COLUMN application_queue_daily_quota INTEGER NOT NULL DEFAULT 3
  CHECK (application_queue_daily_quota BETWEEN 1 AND 25);
ALTER TABLE preferences ADD COLUMN application_follow_up_days INTEGER NOT NULL DEFAULT 7
  CHECK (application_follow_up_days BETWEEN 1 AND 30);

ALTER TABLE applications ADD COLUMN follow_up_notified_at TEXT;
ALTER TABLE application_submission_email_evidence ADD COLUMN message_url TEXT;

CREATE TABLE application_reply_proposals (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  mailbox_key TEXT NOT NULL,
  message_uid TEXT NOT NULL,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  classification TEXT NOT NULL CHECK (classification IN ('interview','rejection','request')),
  proposed_status TEXT NOT NULL CHECK (proposed_status IN ('interview_requested','rejected','assessment')),
  sender_domain TEXT NOT NULL,
  subject TEXT NOT NULL,
  message_date TEXT NOT NULL,
  evidence_excerpt TEXT NOT NULL,
  message_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','dismissed')),
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE(mailbox_key, message_uid)
);
CREATE INDEX application_reply_proposals_pending_idx
  ON application_reply_proposals(status, message_date DESC);
CREATE INDEX application_reply_proposals_application_idx
  ON application_reply_proposals(application_id, message_date DESC);
