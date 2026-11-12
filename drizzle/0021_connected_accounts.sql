CREATE TABLE application_platforms (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('ATS','Job board','Career portal','Other')),
  platform_group TEXT NOT NULL CHECK (platform_group IN ('common','additional'))
);

CREATE TABLE connected_accounts (
  id TEXT PRIMARY KEY,
  platform_id TEXT NOT NULL REFERENCES application_platforms(id) ON DELETE RESTRICT,
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  login_identifier TEXT CHECK (login_identifier IS NULL OR length(login_identifier) <= 320),
  status TEXT NOT NULL DEFAULT 'not_connected' CHECK (status IN ('not_connected','connected','needs_attention','disabled')),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 1000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX connected_account_platform_idx ON connected_accounts(platform_id, status);
CREATE INDEX connected_account_updated_idx ON connected_accounts(updated_at);
