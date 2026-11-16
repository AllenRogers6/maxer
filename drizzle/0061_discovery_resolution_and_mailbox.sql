ALTER TABLE employer_board_discoveries ADD COLUMN resolved_kind TEXT;
ALTER TABLE employer_board_discoveries ADD COLUMN resolved_identifier TEXT;
ALTER TABLE employer_board_discoveries ADD COLUMN resolution_status TEXT NOT NULL DEFAULT 'unresolved';
ALTER TABLE employer_board_discoveries ADD COLUMN last_resolved_at TEXT;

CREATE INDEX employer_discovery_resolution_idx
  ON employer_board_discoveries(resolution_status, last_resolved_at);

CREATE TABLE job_alert_mailbox_messages (
  mailbox_key TEXT NOT NULL,
  message_uid TEXT NOT NULL,
  message_id TEXT,
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('imported','ignored','rejected','failed')),
  imported_count INTEGER NOT NULL DEFAULT 0 CHECK(imported_count >= 0),
  attempts INTEGER NOT NULL DEFAULT 1 CHECK(attempts >= 1),
  last_error TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  PRIMARY KEY(mailbox_key, message_uid),
  CHECK(length(content_hash) = 64)
);
CREATE INDEX job_alert_mailbox_content_idx ON job_alert_mailbox_messages(mailbox_key, content_hash);
CREATE INDEX job_alert_mailbox_messages_status_idx
  ON job_alert_mailbox_messages(mailbox_key, status, received_at);
