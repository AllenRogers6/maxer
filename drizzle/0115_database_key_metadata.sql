CREATE TABLE database_key_metadata (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  key_version INTEGER NOT NULL CHECK(key_version > 0),
  cipher TEXT NOT NULL CHECK(cipher = 'sqlcipher-4'),
  created_at TEXT NOT NULL
);
