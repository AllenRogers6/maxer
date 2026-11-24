export interface HourlyPayRange {
  minCents: number;
  maxCents: number;
}

export type CompensationPeriod = 'hour' | 'day' | 'week' | 'month' | 'year';

export interface CompensationRange {
  minCents: number;
  maxCents: number;
  currency: string;
  period: CompensationPeriod;
}

const currencyCodes = new Set([
  'USD','CAD','AUD','NZD','EUR','GBP','JPY','CHF','INR','SGD','HKD','MXN','BRL',
  'ZAR','SEK','NOK','DKK','PLN','CZK','ILS','KRW','TWD','THB','PHP','MYR','AED'
]);
const numberPattern = '\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?';
const rangePattern = new RegExp(
  '(?:^|[^A-Z0-9])(?:(USD|CAD|AUD|NZD|EUR|GBP|JPY|CHF|INR|SGD|HKD|MXN|BRL|ZAR|SEK|NOK|DKK|PLN|CZK|ILS|KRW|TWD|THB|PHP|MYR|AED)\\s*)?(US\\$|CA\\$|AU\\$|NZ\\$|\\$|€|£|¥)?\\s*(' + numberPattern + ')\\s*(?:-|–|—|\\bto\\b)\\s*(?:(USD|CAD|AUD|NZD|EUR|GBP|JPY|CHF|INR|SGD|HKD|MXN|BRL|ZAR|SEK|NOK|DKK|PLN|CZK|ILS|KRW|TWD|THB|PHP|MYR|AED)\\s*)?(US\\$|CA\\$|AU\\$|NZ\\$|\\$|€|£|¥)?\\s*(' + numberPattern + ')\\s*(?:per\\s+|/\\s*|an?\\s+)?(hour|hr|hourly|day|daily|week|weekly|month|monthly|year|annual|annually)\\b',
  'i'
);

function currencyFor(code: string | undefined, symbol: string | undefined, defaultCurrency?: string): string | null {
  const explicit = code?.toUpperCase();
  if (explicit && currencyCodes.has(explicit)) return explicit;
  const token = symbol?.toUpperCase();
  if (token === '€') return 'EUR';
  if (token === '£') return 'GBP';
  if (token === '¥') return 'JPY';
  if (token === 'CA$') return 'CAD';
  if (token === 'AU$') return 'AUD';
  if (token === 'NZ$') return 'NZD';
  if (token === 'US$') return 'USD';
  if (token === '$' && defaultCurrency && currencyCodes.has(defaultCurrency.toUpperCase())) return defaultCurrency.toUpperCase();
  return null;
}

function periodFor(value: string): CompensationPeriod | null {
  const normalized = value.toLowerCase();
  if (normalized === 'hour' || normalized === 'hr' || normalized === 'hourly') return 'hour';
  if (normalized === 'day' || normalized === 'daily') return 'day';
  if (normalized === 'week' || normalized === 'weekly') return 'week';
  if (normalized === 'month' || normalized === 'monthly') return 'month';
  if (normalized === 'year' || normalized === 'annual' || normalized === 'annually') return 'year';
  return null;
}

export function parseCompensationRange(value: string, defaultCurrency?: string): CompensationRange | null {
  const match = rangePattern.exec(value.replace(/\s+/g, ' ').trim());
  if (!match?.[3] || !match[6] || !match[7]) return null;
  const currency = currencyFor(match[1] || match[4], match[2] || match[5], defaultCurrency);
  const secondCurrency = currencyFor(match[4], match[5], defaultCurrency);
  const period = periodFor(match[7]);
  const minimum = Number(match[3].replaceAll(',', ''));
  const maximum = Number(match[6].replaceAll(',', ''));
  if (!currency || (secondCurrency && secondCurrency !== currency) || !period ||
      !Number.isFinite(minimum) || !Number.isFinite(maximum) ||
      minimum < 0 || maximum < minimum || maximum > 100_000_000 ||
      (period === 'hour' && currency === 'USD' && maximum > 1_000)) return null;
  return {
    minCents: Math.round(minimum * 100),
    maxCents: Math.round(maximum * 100),
    currency,
    period
  };
}

export function parseHourlyPayRange(value: string): HourlyPayRange | null {
  const parsed = parseCompensationRange(value, 'USD');
  return parsed?.period === 'hour' && parsed.currency === 'USD'
    ? { minCents: parsed.minCents, maxCents: parsed.maxCents }
    : null;
}
