CREATE TABLE application_document_exports_new (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK(document_type IN ('resume_tailoring','cover_letter','uploaded_resume')),
  document_id TEXT NOT NULL,
  document_version INTEGER NOT NULL CHECK(document_version > 0),
  format TEXT NOT NULL CHECK(format IN ('txt','pdf','docx')),
  file_sha256 TEXT NOT NULL CHECK(length(file_sha256) = 64),
  byte_length INTEGER NOT NULL CHECK(byte_length >= 0),
  exported_at TEXT NOT NULL
);
INSERT INTO application_document_exports_new
  (id, application_id, document_type, document_id, document_version, format, file_sha256, byte_length, exported_at)
SELECT id, application_id, document_type, document_id, document_version, format, file_sha256, byte_length, exported_at
FROM application_document_exports;
DROP TABLE application_document_exports;
ALTER TABLE application_document_exports_new RENAME TO application_document_exports;
CREATE INDEX application_document_export_application_idx ON application_document_exports(application_id, exported_at);
CREATE INDEX application_document_export_document_idx ON application_document_exports(document_type, document_id, document_version);
