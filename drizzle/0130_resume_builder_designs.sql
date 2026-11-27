CREATE TABLE resume_builder_designs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 240),
  template TEXT NOT NULL CHECK(template IN ('ats','modern','compact','executive','sidebar','minimal','serif','bold','timeline')),
  design_json TEXT NOT NULL CHECK(length(design_json) <= 12000),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX resume_builder_designs_updated_idx ON resume_builder_designs(updated_at DESC, name COLLATE NOCASE);
