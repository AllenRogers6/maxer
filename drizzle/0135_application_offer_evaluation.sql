ALTER TABLE applications
  ADD COLUMN offer_evaluation_json TEXT NOT NULL DEFAULT '{}';
