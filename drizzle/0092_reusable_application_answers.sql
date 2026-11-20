CREATE TABLE application_answer_library (
  question_key TEXT PRIMARY KEY CHECK (length(question_key) = 30),
  ciphertext TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX application_answer_library_updated_idx ON application_answer_library(updated_at);
