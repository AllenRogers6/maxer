ALTER TABLE preferences ADD COLUMN browser_tor_enabled INTEGER NOT NULL DEFAULT 0 CHECK(browser_tor_enabled IN (0,1));
ALTER TABLE preferences ADD COLUMN browser_tor_port INTEGER NOT NULL DEFAULT 9050 CHECK(browser_tor_port BETWEEN 1 AND 65535);
