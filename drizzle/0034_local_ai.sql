CREATE TABLE local_ai_settings (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  provider TEXT NOT NULL DEFAULT 'local' CHECK(provider IN ('local','openai')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  model_id TEXT NOT NULL DEFAULT 'qwen35-writing-4b',
  custom_model_path TEXT,
  custom_model_name TEXT,
  runtime_path TEXT,
  performance_mode TEXT NOT NULL DEFAULT 'balanced' CHECK(performance_mode IN ('low-memory','balanced','full-power')),
  context_tokens INTEGER NOT NULL DEFAULT 8192 CHECK(context_tokens IN (2048,4096,8192,16384,32768)),
  threads INTEGER CHECK(threads IS NULL OR threads BETWEEN 1 AND 64),
  gpu_layers INTEGER NOT NULL DEFAULT -1 CHECK(gpu_layers BETWEEN -1 AND 999),
  max_memory_percent INTEGER NOT NULL DEFAULT 65 CHECK(max_memory_percent BETWEEN 25 AND 90),
  search_enabled INTEGER NOT NULL DEFAULT 0 CHECK(search_enabled IN (0,1)),
  search_endpoint TEXT NOT NULL DEFAULT 'http://127.0.0.1:8080',
  setup_completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
