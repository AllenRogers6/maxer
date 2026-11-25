import { getDatabase } from './db/index.js';
import { fetchPinnedPublic } from './secure-public-fetch.js';

const RATE_ENDPOINT = 'https://api.frankfurter.dev/v2/rates?base=USD';
const RATE_SOURCE = 'Frankfurter v2 reference rates';
const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;
const MAX_RATE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface CurrencyRateStatus {
  base: 'USD';
  source: string | null;
  rateDate: string | null;
  fetchedAt: string | null;
  currencyCount: number;
  stale: boolean;
}

type RateRow = { quote?: unknown; rate?: unknown; date?: unknown };

export function getUsdRates(): Record<string, number> {
  const rows = getDatabase().sqlite.prepare(
    'SELECT currency_code AS currencyCode, usd_per_unit AS usdPerUnit, fetched_at AS fetchedAt FROM currency_rates'
  ).all() as Array<{ currencyCode: string; usdPerUnit: number; fetchedAt: string }>;
  const rates: Record<string, number> = { USD: 1 };
  const now = Date.now();
  for (const row of rows) {
    const age = now - Date.parse(row.fetchedAt);
    if (!/^[A-Z]{3}$/.test(row.currencyCode) || !Number.isFinite(row.usdPerUnit) ||
      row.usdPerUnit <= 0 || !Number.isFinite(age) || age < 0 || age > MAX_RATE_AGE_MS) continue;
    rates[row.currencyCode] = row.usdPerUnit;
  }
  return rates;
}

export function getCurrencyRateStatus(): CurrencyRateStatus {
  const row = getDatabase().sqlite.prepare(
    "SELECT source, rate_date AS rateDate, MAX(fetched_at) AS fetchedAt, COUNT(*) AS currencyCount FROM currency_rates GROUP BY source, rate_date ORDER BY fetchedAt DESC LIMIT 1"
  ).get() as { source: string; rateDate: string; fetchedAt: string; currencyCount: number } | undefined;
  const age = row?.fetchedAt ? Date.now() - Date.parse(row.fetchedAt) : Number.POSITIVE_INFINITY;
  return {
    base: 'USD',
    source: row?.source ?? null,
    rateDate: row?.rateDate ?? null,
    fetchedAt: row?.fetchedAt ?? null,
    currencyCount: Number(row?.currencyCount ?? 1),
    stale: !Number.isFinite(age) || age < 0 || age > MAX_RATE_AGE_MS
  };
}

export async function refreshExchangeRates(force = false): Promise<CurrencyRateStatus> {
  const current = getCurrencyRateStatus();
  const age = current.fetchedAt ? Date.now() - Date.parse(current.fetchedAt) : Number.POSITIVE_INFINITY;
  if (!force && Number.isFinite(age) && age >= 0 && age < REFRESH_INTERVAL_MS && !current.stale) return current;

  const response = await fetchPinnedPublic(RATE_ENDPOINT, {
    headers: { accept: 'application/json', 'user-agent': 'Maxer/0.1 (local job matching)' },
    signal: AbortSignal.timeout(10000),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('Exchange-rate provider returned HTTP ' + response.status + '.');
  const contentLength = Number(response.headers.get('content-length') ?? 0);
  if (contentLength > 512 * 1024) throw new Error('Exchange-rate response exceeded the size limit.');
  const body = await response.text();
  if (body.length > 512 * 1024) throw new Error('Exchange-rate response exceeded the size limit.');

  let parsed: unknown;
  try { parsed = JSON.parse(body); }
  catch { throw new Error('Exchange-rate provider returned invalid JSON.'); }
  if (!Array.isArray(parsed) || parsed.length < 20) throw new Error('Exchange-rate provider returned an incomplete rate set.');

  const rows: Array<{ currency: string; usdPerUnit: number; date: string }> = [];
  for (const item of parsed as RateRow[]) {
    if (typeof item.quote !== 'string' || !/^[A-Z]{3}$/.test(item.quote) ||
      typeof item.rate !== 'number' || !Number.isFinite(item.rate) || item.rate <= 0 ||
      typeof item.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
    rows.push({ currency: item.quote, usdPerUnit: 1 / item.rate, date: item.date });
  }
  if (rows.length < 20) throw new Error('Exchange-rate provider returned too few supported currencies.');

  const rateDate = rows[0]?.date;
  if (!rateDate || rows.some((row) => row.date !== rateDate)) throw new Error('Exchange-rate response contains inconsistent dates.');
  const fetchedAt = new Date().toISOString();
  const client = getDatabase().sqlite;
  const upsert = client.prepare(
    'INSERT INTO currency_rates(currency_code, usd_per_unit, rate_date, fetched_at, source) VALUES(?,?,?,?,?) ' +
    'ON CONFLICT(currency_code) DO UPDATE SET usd_per_unit=excluded.usd_per_unit, rate_date=excluded.rate_date, fetched_at=excluded.fetched_at, source=excluded.source'
  );
  client.transaction(() => {
    client.prepare("DELETE FROM currency_rates WHERE currency_code != 'USD'").run();
    upsert.run('USD', 1, rateDate, fetchedAt, RATE_SOURCE);
    for (const row of rows) upsert.run(row.currency, row.usdPerUnit, rateDate, fetchedAt, RATE_SOURCE);
  })();

  return getCurrencyRateStatus();
}
