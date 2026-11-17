CREATE TABLE source_access_policies (
  id TEXT PRIMARY KEY,
  source_configuration_id TEXT NOT NULL UNIQUE REFERENCES source_configurations(id) ON DELETE CASCADE,
  access_type TEXT NOT NULL CHECK(access_type IN ('official_api','licensed_feed','public_feed','public_page','employer_ats','manual')),
  host TEXT NOT NULL CHECK(length(host) BETWEEN 1 AND 253),
  status TEXT NOT NULL DEFAULT 'unreviewed' CHECK(status IN ('unreviewed','approved','restricted','revoked','expired')),
  evidence_url TEXT,
  terms_url TEXT,
  attribution_text TEXT CHECK(attribution_text IS NULL OR length(attribution_text) <= 1000),
  retention_days INTEGER CHECK(retention_days IS NULL OR retention_days BETWEEN 1 AND 3650),
  requests_per_minute INTEGER NOT NULL DEFAULT 10 CHECK(requests_per_minute BETWEEN 1 AND 120),
  max_pages INTEGER NOT NULL DEFAULT 1 CHECK(max_pages BETWEEN 1 AND 100),
  review_notes TEXT CHECK(review_notes IS NULL OR length(review_notes) <= 4000),
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX source_access_policy_status_idx ON source_access_policies(status, access_type);

CREATE TABLE source_access_capabilities (
  policy_id TEXT NOT NULL REFERENCES source_access_policies(id) ON DELETE CASCADE,
  capability TEXT NOT NULL CHECK(capability IN (
    'jobs.discover','jobs.fetch_details','jobs.store','jobs.display',
    'applications.open','applications.browser_assist','applications.autofill',
    'applications.attach_documents','applications.screening_assist','applications.submit'
  )),
  allowed INTEGER NOT NULL DEFAULT 0 CHECK(allowed IN (0,1)),
  permission_basis TEXT CHECK(permission_basis IS NULL OR permission_basis IN (
    'api_documentation','terms_of_service','partner_agreement','written_authorization'
  )),
  evidence_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(policy_id, capability),
  CHECK(allowed = 0 OR permission_basis IS NOT NULL)
);

INSERT INTO source_access_policies (
  id, source_configuration_id, access_type, host, status, evidence_url,
  requests_per_minute, max_pages, created_at, updated_at
)
SELECT
  'source-policy:' || s.id,
  s.id,
  CASE s.kind
    WHEN 'greenhouse' THEN 'employer_ats'
    WHEN 'lever' THEN 'employer_ats'
    WHEN 'jobicy' THEN 'public_feed'
    WHEN 'remoteok' THEN 'public_feed'
    WHEN 'adzuna' THEN 'official_api'
    WHEN 'usajobs' THEN 'official_api'
    ELSE 'manual'
  END,
  CASE s.kind
    WHEN 'greenhouse' THEN 'boards-api.greenhouse.io'
    WHEN 'lever' THEN 'api.lever.co'
    WHEN 'jobicy' THEN 'jobicy.com'
    WHEN 'remoteok' THEN 'remoteok.com'
    WHEN 'adzuna' THEN 'api.adzuna.com'
    WHEN 'usajobs' THEN 'data.usajobs.gov'
    ELSE 'unknown'
  END,
  'unreviewed',
  CASE s.kind
    WHEN 'greenhouse' THEN 'https://docs.greenhouse.io/job-board'
    WHEN 'lever' THEN 'https://github.com/lever/postings-api'
    WHEN 'jobicy' THEN 'https://jobicy.com/api'
    WHEN 'remoteok' THEN 'https://remoteok.com/api'
    WHEN 'adzuna' THEN 'https://developer.adzuna.com/'
    WHEN 'usajobs' THEN 'https://developer.usajobs.gov/'
    ELSE NULL
  END,
  10,
  1,
  s.created_at,
  s.created_at
FROM source_configurations s;

INSERT INTO source_access_capabilities (
  policy_id, capability, allowed, created_at, updated_at
)
SELECT p.id, c.capability, 0, p.created_at, p.updated_at
FROM source_access_policies p
CROSS JOIN (
  SELECT 'jobs.discover' AS capability
  UNION ALL SELECT 'jobs.fetch_details'
  UNION ALL SELECT 'jobs.store'
  UNION ALL SELECT 'jobs.display'
) c;
