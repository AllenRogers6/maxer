ALTER TABLE resume_builder_documents RENAME TO resume_builder_documents_previous;

CREATE TABLE resume_builder_documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 180),
  content_json TEXT NOT NULL CHECK(length(content_json) <= 60000),
  sections_json TEXT NOT NULL CHECK(length(sections_json) <= 40000),
  template TEXT NOT NULL CHECK(template IN (
    'ats','modern','compact','executive','sidebar','minimal','serif','bold','timeline','custom',
    'academic','research','faculty','international','scholar','comprehensive','cv-custom'
  )),
  design_json TEXT NOT NULL CHECK(length(design_json) <= 12000),
  source_kind TEXT NOT NULL CHECK(source_kind IN ('profile','uploaded','tailoring')),
  source_id TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO resume_builder_documents (
  id, title, content_json, sections_json, template, design_json,
  source_kind, source_id, version, created_at, updated_at
)
SELECT
  id, title, content_json, sections_json, template, design_json,
  source_kind, source_id, version, created_at, updated_at
FROM resume_builder_documents_previous;

DROP TABLE resume_builder_documents_previous;

CREATE INDEX resume_builder_documents_updated_idx
  ON resume_builder_documents(updated_at DESC);

ALTER TABLE resume_builder_designs RENAME TO resume_builder_designs_previous;

CREATE TABLE resume_builder_designs (
  id TEXT PRIMARY KEY,
  studio_kind TEXT NOT NULL DEFAULT 'resume' CHECK(studio_kind IN ('resume', 'cv')),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 240),
  template TEXT NOT NULL CHECK(template IN (
    'ats','modern','compact','executive','sidebar','minimal','serif','bold','timeline','custom',
    'academic','research','faculty','international','scholar','comprehensive','cv-custom'
  )),
  design_json TEXT NOT NULL CHECK(length(design_json) <= 12000),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO resume_builder_designs (
  id, studio_kind, name, description, template, design_json, version, created_at, updated_at
)
SELECT
  id, studio_kind, name, description, template, design_json, version, created_at, updated_at
FROM resume_builder_designs_previous;

DROP TABLE resume_builder_designs_previous;

CREATE INDEX resume_builder_designs_updated_idx
  ON resume_builder_designs(updated_at DESC, name COLLATE NOCASE);

CREATE INDEX resume_builder_designs_studio_updated_idx
  ON resume_builder_designs(studio_kind, updated_at DESC, name COLLATE NOCASE);
