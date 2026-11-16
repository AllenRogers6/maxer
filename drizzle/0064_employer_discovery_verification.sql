ALTER TABLE employer_board_discoveries ADD COLUMN display_name TEXT;
ALTER TABLE employer_board_discoveries ADD COLUMN canonical_careers_url TEXT;
ALTER TABLE employer_board_discoveries ADD COLUMN name_source TEXT;
CREATE INDEX employer_discovery_name_idx
  ON employer_board_discoveries(display_name, last_seen_at);

CREATE TABLE employer_board_verification_leases (
  directory_id TEXT PRIMARY KEY,
  lease_owner TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX employer_verification_lease_expiry_idx
  ON employer_board_verification_leases(expires_at);
