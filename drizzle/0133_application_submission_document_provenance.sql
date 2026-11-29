CREATE TABLE application_submission_documents (
  id TEXT PRIMARY KEY,
  submission_run_id TEXT NOT NULL REFERENCES application_submission_runs(id) ON DELETE CASCADE,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  document_export_id TEXT REFERENCES application_document_exports(id) ON DELETE SET NULL,
  document_type TEXT CHECK(document_type IS NULL OR document_type IN ('resume_tailoring','cover_letter','uploaded_resume')),
  document_id TEXT,
  document_version INTEGER CHECK(document_version IS NULL OR document_version > 0),
  format TEXT CHECK(format IS NULL OR format IN ('txt','pdf','docx')),
  filename TEXT NOT NULL CHECK(length(filename) BETWEEN 1 AND 200),
  field_label TEXT NOT NULL CHECK(length(field_label) BETWEEN 1 AND 500),
  content_type TEXT NOT NULL CHECK(length(content_type) BETWEEN 1 AND 120),
  byte_length INTEGER NOT NULL CHECK(byte_length >= 0),
  file_sha256 TEXT CHECK(file_sha256 IS NULL OR length(file_sha256) = 64),
  required INTEGER NOT NULL CHECK(required IN (0,1)),
  evidence_source TEXT NOT NULL CHECK(evidence_source IN ('maxer_upload_verified','matched_export','employer_file_input')),
  recorded_at TEXT NOT NULL,
  CHECK((document_type IS NULL AND document_id IS NULL AND document_version IS NULL) OR (document_type IS NOT NULL AND document_id IS NOT NULL AND document_version IS NOT NULL)),
  CHECK(document_export_id IS NULL OR file_sha256 IS NOT NULL)
);
CREATE INDEX application_submission_document_run_idx ON application_submission_documents(submission_run_id);
CREATE INDEX application_submission_document_application_idx ON application_submission_documents(application_id, recorded_at);
