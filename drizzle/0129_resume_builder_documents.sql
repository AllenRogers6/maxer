CREATE TABLE resume_builder_documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 180),
  content_json TEXT NOT NULL CHECK(length(content_json) <= 60000),
  sections_json TEXT NOT NULL CHECK(length(sections_json) <= 40000),
  template TEXT NOT NULL CHECK(template IN ('ats','modern','compact','executive','sidebar','minimal','serif','bold','timeline')),
  design_json TEXT NOT NULL CHECK(length(design_json) <= 12000),
  source_kind TEXT NOT NULL CHECK(source_kind IN ('profile','uploaded','tailoring')),
  source_id TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX resume_builder_documents_updated_idx ON resume_builder_documents(updated_at DESC);
