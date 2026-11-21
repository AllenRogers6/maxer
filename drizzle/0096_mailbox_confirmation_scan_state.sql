ALTER TABLE job_alert_mailbox_messages ADD COLUMN confirmation_scanned_at TEXT;

CREATE INDEX job_alert_mailbox_confirmation_scan_idx
  ON job_alert_mailbox_messages(status, confirmation_scanned_at, received_at);
