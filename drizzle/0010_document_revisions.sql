CREATE TABLE resume_tailoring_revisions (
  id TEXT PRIMARY KEY,
  resume_tailoring_id TEXT NOT NULL REFERENCES resume_tailorings(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK(version > 0),
  status TEXT NOT NULL CHECK(status IN ('draft','confirmed')),
  content_json TEXT NOT NULL,
  change_note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(resume_tailoring_id, version)
);
CREATE INDEX resume_tailoring_revision_history_idx ON resume_tailoring_revisions(resume_tailoring_id, created_at);
INSERT INTO resume_tailoring_revisions (id, resume_tailoring_id, version, status, content_json, change_note, created_at)
SELECT lower(hex(randomblob(16))), id, 1, status, content_json, 'Existing saved version', updated_at
FROM resume_tailorings;

CREATE TABLE cover_letter_revisions (
  id TEXT PRIMARY KEY,
  cover_letter_id TEXT NOT NULL REFERENCES cover_letters(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK(version > 0),
  status TEXT NOT NULL CHECK(status IN ('draft','confirmed')),
  content_json TEXT NOT NULL,
  change_note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(cover_letter_id, version)
);
CREATE INDEX cover_letter_revision_history_idx ON cover_letter_revisions(cover_letter_id, created_at);
INSERT INTO cover_letter_revisions (id, cover_letter_id, version, status, content_json, change_note, created_at)
SELECT lower(hex(randomblob(16))), id, 1, status, content_json, 'Existing saved version', updated_at
FROM cover_letters;
