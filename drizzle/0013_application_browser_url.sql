ALTER TABLE applications ADD COLUMN browser_application_url TEXT CHECK(browser_application_url IS NULL OR length(browser_application_url) <= 2048);
