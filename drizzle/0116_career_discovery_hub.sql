CREATE TABLE onet_work_values (
  occupation_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE,
  value_code TEXT NOT NULL CHECK(value_code IN ('achievement','independence','recognition','relationships','support','workingConditions')),
  value_score REAL NOT NULL CHECK(value_score BETWEEN 1 AND 7),
  PRIMARY KEY(occupation_code, value_code)
);
CREATE INDEX onet_work_values_lookup_idx ON onet_work_values(value_code, occupation_code);

ALTER TABLE career_assessments ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
UPDATE career_assessments SET updated_at=created_at WHERE updated_at='';
CREATE INDEX career_assessments_updated_idx ON career_assessments(updated_at);
