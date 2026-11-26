ALTER TABLE career_learning_resources
  ADD COLUMN access TEXT NOT NULL DEFAULT 'unknown'
  CHECK(access IN ('free','freemium','paid','unknown'));

CREATE TABLE career_learning_recommendation_preferences (
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  occupation_code TEXT NOT NULL CHECK(length(occupation_code) = 10),
  resource_url TEXT NOT NULL CHECK(length(resource_url) BETWEEN 9 AND 2048 AND substr(resource_url, 1, 8) = 'https://'),
  hidden_at TEXT NOT NULL,
  PRIMARY KEY(owner_id, occupation_code, resource_url)
);
CREATE INDEX career_learning_recommendation_owner_occupation_idx
  ON career_learning_recommendation_preferences(owner_id, occupation_code, hidden_at DESC);
