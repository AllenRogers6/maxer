ALTER TABLE preferences
ADD COLUMN recommendation_embedding_dimensions INTEGER NOT NULL DEFAULT 768 CHECK (recommendation_embedding_dimensions IN (256, 768));

ALTER TABLE preferences
ADD COLUMN recommendation_reranker_enabled INTEGER NOT NULL DEFAULT 0 CHECK (recommendation_reranker_enabled IN (0, 1));

CREATE TABLE recommendation_profile_entry_embeddings (
  entry_id TEXT PRIMARY KEY REFERENCES resume_profile_entries(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  dimensions INTEGER NOT NULL CHECK (dimensions IN (256, 768)),
  embedding BLOB NOT NULL,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  embedded_at TEXT NOT NULL
);

CREATE INDEX recommendation_profile_entry_embeddings_model_idx
ON recommendation_profile_entry_embeddings(model_id, embedded_at);

CREATE TABLE recommendation_requirement_embeddings (
  requirement_key TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  parser_version TEXT NOT NULL,
  canonical_key TEXT NOT NULL,
  category TEXT NOT NULL,
  requirement_text TEXT NOT NULL,
  source_text TEXT NOT NULL,
  start_offset INTEGER NOT NULL,
  end_offset INTEGER NOT NULL,
  model_id TEXT NOT NULL,
  dimensions INTEGER NOT NULL CHECK (dimensions IN (256, 768)),
  embedding BLOB NOT NULL,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  embedded_at TEXT NOT NULL,
  CHECK (start_offset >= 0 AND end_offset > start_offset)
);

CREATE INDEX recommendation_requirement_embeddings_job_idx
ON recommendation_requirement_embeddings(job_posting_id, model_id);

CREATE TABLE recommendation_vector_benchmarks (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  model_id TEXT NOT NULL,
  sample_size INTEGER NOT NULL,
  float32_elapsed_ms REAL NOT NULL,
  int8_elapsed_ms REAL NOT NULL,
  int8_top50_overlap REAL NOT NULL,
  dimensions_768_elapsed_ms REAL NOT NULL,
  dimensions_256_elapsed_ms REAL NOT NULL,
  matryoshka_top50_overlap REAL NOT NULL,
  measured_at TEXT NOT NULL
);

CREATE TABLE local_ai_runtime_benchmarks (
  model_id TEXT PRIMARY KEY,
  hardware_fingerprint TEXT NOT NULL,
  elapsed_ms REAL NOT NULL,
  response_chars INTEGER NOT NULL,
  benchmarked_at TEXT NOT NULL
);
