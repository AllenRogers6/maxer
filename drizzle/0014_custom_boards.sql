CREATE TABLE custom_boards (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 120),
  board_url TEXT NOT NULL CHECK(length(board_url) BETWEEN 1 AND 2048),
  platform_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX custom_boards_url_unique ON custom_boards(lower(board_url));
CREATE INDEX custom_board_enabled_idx ON custom_boards(enabled, display_name);
