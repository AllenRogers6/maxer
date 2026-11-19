ALTER TABLE preferences ADD COLUMN market_data_provider TEXT NOT NULL DEFAULT 'bls'
  CHECK (market_data_provider IN ('bls', 'world-bank'));
ALTER TABLE preferences ADD COLUMN market_data_scope TEXT NOT NULL DEFAULT 'world'
  CHECK (market_data_scope IN ('world', 'country'));
ALTER TABLE preferences ADD COLUMN market_data_country_code TEXT NOT NULL DEFAULT 'USA'
  CHECK (length(market_data_country_code) = 3);
