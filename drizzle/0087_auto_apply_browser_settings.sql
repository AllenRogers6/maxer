ALTER TABLE preferences ADD COLUMN browser_headless INTEGER NOT NULL DEFAULT 0 CHECK (browser_headless IN (0, 1));
