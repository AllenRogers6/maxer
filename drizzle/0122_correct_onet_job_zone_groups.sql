DROP INDEX IF EXISTS onet_job_zone_idx;
DROP TABLE IF EXISTS onet_occupation_job_zones;

CREATE TABLE onet_occupation_job_zones (
  occupation_code TEXT PRIMARY KEY REFERENCES onet_occupations(code) ON DELETE CASCADE,
  job_zone INTEGER NOT NULL CHECK(job_zone IN (2, 3, 4, 5))
);

CREATE INDEX onet_job_zone_idx ON onet_occupation_job_zones(job_zone, occupation_code);
