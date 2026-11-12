CREATE TABLE credential_provider_links (
  account_id TEXT PRIMARY KEY REFERENCES connected_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('keepassxc','bitwarden','1password','protonpass')),
  item_ref TEXT NOT NULL CHECK (length(item_ref) BETWEEN 1 AND 4096),
  item_title TEXT NOT NULL CHECK (length(item_title) BETWEEN 1 AND 256),
  vault_name TEXT,
  item_url TEXT NOT NULL,
  linked_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX credential_provider_links_provider_idx ON credential_provider_links(provider, item_title);
