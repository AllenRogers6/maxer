CREATE TABLE currency_rates (
  currency_code TEXT PRIMARY KEY,
  usd_per_unit REAL NOT NULL CHECK(usd_per_unit > 0),
  rate_date TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  source TEXT NOT NULL
);
INSERT INTO currency_rates(currency_code, usd_per_unit, rate_date, fetched_at, source)
VALUES('USD', 1.0, '1970-01-01', '1970-01-01T00:00:00.000Z', 'identity');
