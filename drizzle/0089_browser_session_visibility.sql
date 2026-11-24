ALTER TABLE browser_assistance_sessions ADD COLUMN headless INTEGER NOT NULL DEFAULT 0 CHECK (headless IN (0, 1));
