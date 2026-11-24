CREATE TABLE resume_tailoring_cache (
  profile_hash TEXT NOT NULL CHECK(length(profile_hash) = 64),
  posting_hash TEXT NOT NULL CHECK(length(posting_hash) = 64),
  template TEXT NOT NULL CHECK(template IN ('ats:standard','modern:standard','compact:standard','executive:standard','ats:extreme','modern:extreme','compact:extreme','executive:extreme')),
  content_json TEXT NOT NULL,
  analysis_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(profile_hash, posting_hash, template)
);
CREATE INDEX resume_tailoring_cache_created_idx ON resume_tailoring_cache(created_at);

CREATE TABLE resume_evidence_snippets (
  id TEXT PRIMARY KEY,
  source_entry_id TEXT NOT NULL,
  source_entry_locator TEXT NOT NULL,
  source_entry_hash TEXT NOT NULL CHECK(length(source_entry_hash) = 64),
  source_text_snapshot TEXT NOT NULL,
  snippet_text TEXT NOT NULL CHECK(length(snippet_text) BETWEEN 3 AND 1200),
  reviewed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX resume_evidence_snippet_source_idx ON resume_evidence_snippets(source_entry_id, source_entry_locator, updated_at);
