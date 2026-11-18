CREATE TABLE user_plugin_storage (
  plugin_id TEXT NOT NULL REFERENCES user_plugins(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL CHECK(length(storage_key) BETWEEN 1 AND 80),
  value_json TEXT NOT NULL CHECK(length(value_json) <= 16384),
  updated_at TEXT NOT NULL,
  PRIMARY KEY(plugin_id, storage_key)
);
CREATE INDEX user_plugin_storage_updated_idx ON user_plugin_storage(plugin_id, updated_at);
