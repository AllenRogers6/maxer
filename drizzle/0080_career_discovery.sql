CREATE TABLE onet_career_interests (
  occupation_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE,
  interest_code TEXT NOT NULL CHECK(interest_code IN ('R','I','A','S','E','C')),
  interest_score REAL NOT NULL CHECK(interest_score BETWEEN 0 AND 100),
  PRIMARY KEY(occupation_code, interest_code)
);
CREATE INDEX onet_career_interests_lookup_idx ON onet_career_interests(interest_code, occupation_code);

CREATE TABLE onet_occupation_tasks (
  occupation_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  task_text TEXT NOT NULL,
  task_type TEXT NOT NULL DEFAULT 'Core',
  PRIMARY KEY(occupation_code, task_id)
);
CREATE INDEX onet_occupation_tasks_lookup_idx ON onet_occupation_tasks(occupation_code, task_type);

CREATE TABLE career_assessments (
  id TEXT PRIMARY KEY,
  answers_json TEXT NOT NULL,
  interest_profile_json TEXT NOT NULL,
  matches_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX career_assessments_created_idx ON career_assessments(created_at);

UPDATE labor_market_cache SET next_refresh_at='1970-01-01T00:00:00.000Z' WHERE id=1;
