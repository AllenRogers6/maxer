ALTER TABLE source_access_capabilities
ADD COLUMN uses_default INTEGER NOT NULL DEFAULT 0 CHECK(uses_default IN (0,1));

UPDATE source_access_capabilities
SET uses_default = 1
WHERE allowed = 0
  AND permission_basis IS NULL
  AND evidence_url IS NULL
  AND policy_id IN (
    SELECT id FROM source_access_policies WHERE status = 'unreviewed'
  );

CREATE TABLE source_access_defaults (
  capability TEXT PRIMARY KEY CHECK(capability IN (
    'jobs.discover','jobs.fetch_details','jobs.store','jobs.display',
    'applications.open','applications.browser_assist','applications.autofill',
    'applications.attach_documents','applications.screening_assist','applications.submit'
  )),
  allowed INTEGER NOT NULL CHECK(allowed IN (0,1)),
  updated_at TEXT NOT NULL
);

INSERT INTO source_access_defaults (capability, allowed, updated_at) VALUES
  ('jobs.discover', 1, CURRENT_TIMESTAMP),
  ('jobs.fetch_details', 1, CURRENT_TIMESTAMP),
  ('jobs.store', 1, CURRENT_TIMESTAMP),
  ('jobs.display', 1, CURRENT_TIMESTAMP),
  ('applications.open', 0, CURRENT_TIMESTAMP),
  ('applications.browser_assist', 0, CURRENT_TIMESTAMP),
  ('applications.autofill', 0, CURRENT_TIMESTAMP),
  ('applications.attach_documents', 0, CURRENT_TIMESTAMP),
  ('applications.screening_assist', 0, CURRENT_TIMESTAMP),
  ('applications.submit', 0, CURRENT_TIMESTAMP);
