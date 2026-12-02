CREATE TABLE achievement_library (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  context TEXT NOT NULL,
  action TEXT NOT NULL,
  result TEXT NOT NULL,
  impact TEXT NOT NULL DEFAULT '',
  skills_json TEXT NOT NULL DEFAULT '[]',
  evidence_notes TEXT NOT NULL DEFAULT '',
  evidence_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CONSTRAINT achievement_library_title_check CHECK (length(trim(title)) BETWEEN 1 AND 120),
  CONSTRAINT achievement_library_category_check CHECK (category IN ('work','project','education','volunteer','community','personal')),
  CONSTRAINT achievement_library_context_check CHECK (length(trim(context)) BETWEEN 1 AND 500),
  CONSTRAINT achievement_library_action_check CHECK (length(trim(action)) BETWEEN 1 AND 1600),
  CONSTRAINT achievement_library_result_check CHECK (length(trim(result)) BETWEEN 1 AND 1200),
  CONSTRAINT achievement_library_impact_check CHECK (length(impact) <= 240),
  CONSTRAINT achievement_library_skills_check CHECK (length(skills_json) <= 4096),
  CONSTRAINT achievement_library_evidence_notes_check CHECK (length(evidence_notes) <= 1500),
  CONSTRAINT achievement_library_evidence_url_check CHECK (evidence_url IS NULL OR (length(evidence_url) BETWEEN 9 AND 2048 AND substr(evidence_url,1,8) = 'https://')),
  CONSTRAINT achievement_library_status_check CHECK (status IN ('draft','reviewed'))
);

CREATE INDEX achievement_library_owner_updated_idx
  ON achievement_library(owner_id, updated_at DESC, created_at DESC);
