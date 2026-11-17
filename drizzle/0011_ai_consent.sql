CREATE TABLE ai_consent_events (
  id TEXT PRIMARY KEY,
  document_type TEXT NOT NULL CHECK(document_type IN ('resume','cover_letter')),
  document_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  data_categories_json TEXT NOT NULL,
  consented_at TEXT NOT NULL
);
CREATE INDEX ai_consent_document_idx ON ai_consent_events(document_type, document_id, consented_at);
