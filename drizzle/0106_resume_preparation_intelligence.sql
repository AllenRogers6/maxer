CREATE TABLE resume_tailoring_cache (
  cache_key TEXT PRIMARY KEY,
  profile_hash TEXT NOT NULL,
  posting_hash TEXT NOT NULL,
  template TEXT NOT NULL CHECK (template IN ('ats','modern','compact','executive')),
  intensity TEXT NOT NULL CHECK (intensity IN ('standard','extreme')),
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  CHECK (length(profile_hash) = 64),
  CHECK (length(posting_hash) = 64)
);
CREATE INDEX resume_tailoring_cache_used_idx ON resume_tailoring_cache(last_used_at);

CREATE TABLE resume_evidence_snippets (
  id TEXT PRIMARY KEY,
  source_entry_id TEXT NOT NULL,
  source_section TEXT NOT NULL,
  source_entry_type TEXT NOT NULL,
  source_group_id TEXT,
  source_sort_order INTEGER NOT NULL,
  source_title TEXT,
  source_organization TEXT,
  source_hash TEXT NOT NULL,
  source_text TEXT NOT NULL,
  snippet_text TEXT NOT NULL,
  label TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(source_hash) = 64),
  CHECK (length(label) BETWEEN 1 AND 100),
  CHECK (length(source_text) BETWEEN 1 AND 12000),
  CHECK (length(snippet_text) BETWEEN 1 AND 12000)
);
CREATE INDEX resume_evidence_snippets_updated_idx ON resume_evidence_snippets(updated_at);
