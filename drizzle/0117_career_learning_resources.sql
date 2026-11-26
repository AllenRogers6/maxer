CREATE TABLE career_learning_resources (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  occupation_code TEXT NOT NULL CHECK(length(occupation_code) = 10),
  title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),
  url TEXT NOT NULL CHECK(length(url) BETWEEN 9 AND 2048 AND substr(url, 1, 8) = 'https://'),
  category TEXT NOT NULL CHECK(category IN ('course','official','practice','community','reference','other')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX career_learning_resources_owner_occupation_url_idx
  ON career_learning_resources(owner_id, occupation_code, url);
CREATE INDEX career_learning_resources_owner_occupation_idx
  ON career_learning_resources(owner_id, occupation_code, created_at DESC);
