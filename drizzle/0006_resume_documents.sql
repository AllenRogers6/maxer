CREATE TABLE resume_documents (
  id TEXT PRIMARY KEY,
  original_filename TEXT NOT NULL CHECK(length(original_filename) BETWEEN 1 AND 180),
  media_type TEXT NOT NULL CHECK(media_type IN ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 10485760),
  sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
  storage_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX resume_documents_created_idx ON resume_documents(created_at);
