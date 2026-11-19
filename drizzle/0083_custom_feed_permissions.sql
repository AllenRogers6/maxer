ALTER TABLE custom_feeds
ADD COLUMN permissions_json TEXT NOT NULL DEFAULT '{}';
