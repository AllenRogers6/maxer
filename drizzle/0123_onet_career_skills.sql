CREATE TABLE onet_occupation_transferable_skills (
  occupation_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE,
  element_id TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  importance_score REAL NOT NULL CHECK(importance_score BETWEEN 1 AND 5),
  level_score REAL NOT NULL CHECK(level_score BETWEEN 0 AND 7),
  PRIMARY KEY (occupation_code, element_id)
);
CREATE INDEX onet_transferable_skills_lookup_idx ON onet_occupation_transferable_skills(occupation_code, element_id);

CREATE TABLE onet_occupation_software_skills (
  occupation_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE,
  element_id TEXT NOT NULL,
  software_skill TEXT NOT NULL,
  hot_technology INTEGER NOT NULL DEFAULT 0 CHECK(hot_technology IN (0, 1)),
  in_demand INTEGER NOT NULL DEFAULT 0 CHECK(in_demand IN (0, 1)),
  PRIMARY KEY (occupation_code, element_id, software_skill)
);
CREATE INDEX onet_software_skills_lookup_idx ON onet_occupation_software_skills(occupation_code, software_skill);
