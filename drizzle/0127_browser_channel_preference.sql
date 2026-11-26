ALTER TABLE preferences
ADD COLUMN browser_channel TEXT NOT NULL DEFAULT 'chromium'
CHECK(browser_channel IN ('chromium','chrome','msedge'));
