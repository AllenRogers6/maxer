CREATE TABLE networking_contacts (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) BETWEEN 1 AND 120),
  company TEXT NOT NULL DEFAULT '' CHECK (length(company) <= 160),
  role TEXT NOT NULL DEFAULT '' CHECK (length(role) <= 160),
  email TEXT CHECK (email IS NULL OR length(email) <= 320),
  phone TEXT CHECK (phone IS NULL OR length(phone) <= 80),
  linkedin_url TEXT CHECK (linkedin_url IS NULL OR length(linkedin_url) <= 2048),
  relationship_type TEXT NOT NULL CHECK (relationship_type IN ('recruiter','hiring_manager','colleague','mentor','peer','referral','other')),
  status TEXT NOT NULL DEFAULT 'prospect' CHECK (status IN ('prospect','contacted','connected','inactive')),
  source TEXT NOT NULL DEFAULT '' CHECK (length(source) <= 160),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 4000),
  next_follow_up_at TEXT,
  last_contacted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX networking_contacts_owner_name_idx ON networking_contacts(owner_id, full_name COLLATE NOCASE);
CREATE INDEX networking_contacts_owner_follow_up_idx ON networking_contacts(owner_id, next_follow_up_at);

CREATE TABLE networking_interactions (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES networking_contacts(id) ON DELETE CASCADE,
  application_id TEXT REFERENCES applications(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('email','call','meeting','message','event','note')),
  summary TEXT NOT NULL CHECK (length(trim(summary)) BETWEEN 1 AND 2000),
  occurred_at TEXT NOT NULL,
  next_follow_up_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX networking_interactions_contact_timeline_idx ON networking_interactions(owner_id, contact_id, occurred_at DESC);

CREATE TABLE calendar_feed_tokens (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL UNIQUE REFERENCES owners(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  created_at TEXT NOT NULL,
  last_accessed_at TEXT
);
