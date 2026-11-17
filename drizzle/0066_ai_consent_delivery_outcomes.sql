ALTER TABLE ai_consent_events ADD COLUMN payload_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_consent_events ADD COLUMN outcome TEXT NOT NULL DEFAULT 'unknown' CHECK(outcome IN ('pending','succeeded','failed','unknown'));
ALTER TABLE ai_consent_events ADD COLUMN failure_category TEXT;
ALTER TABLE ai_consent_events ADD COLUMN completed_at TEXT;
CREATE INDEX ai_consent_outcome_idx ON ai_consent_events(outcome, consented_at);
