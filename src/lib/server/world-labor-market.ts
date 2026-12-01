import { fetchPinnedPublic } from './secure-public-fetch.js';

const WORLD_BANK_API = 'https://api.worldbank.org/v2';
const MAX_RESPONSE_BYTES = 3 * 1024 * 1024;
const COUNTRY_CACHE_MS = 24 * 60 * 60 * 1000;
const INDICATORS = [
  { id: 'SL.UEM.TOTL.ZS', key: 'unemployment', label: 'Unemployment rate', unit: '%', favorable: 'lower' },
  { id: 'SL.UEM.1524.ZS', key: 'youthUnemployment', label: 'Youth unemployment', unit: '%', favorable: 'lower' },
  { id: 'SL.TLF.CACT.ZS', key: 'laborForceParticipation', label: 'Labor-force participation', unit: '%', favorable: 'higher' },
  { id: 'SL.EMP.TOTL.SP.ZS', key: 'employmentPopulation', label: 'Employment-to-population ratio', unit: '%', favorable: 'higher' },
  { id: 'SL.SRV.EMPL.ZS', key: 'servicesEmployment', label: 'Employment in services', unit: '% of employment', favorable: 'neutral' },
  { id: 'SL.IND.EMPL.ZS', key: 'industryEmployment', label: 'Employment in industry', unit: '% of employment', favorable: 'neutral' },
  { id: 'SL.AGR.EMPL.ZS', key: 'agricultureEmployment', label: 'Employment in agriculture', unit: '% of employment', favorable: 'neutral' }
] as const;

export interface WorldBankCountryOption { code: string; name: string; }
interface WorldBankIndicator {
  id: string;
  key: string;
  label: string;
  unit: string;
  value: number;
  year: number;
  previousValue: number | null;
  previousYear: number | null;
  change: number | null;
}
interface WorldBankInsight {
  title: string;
  detail: string;
  direction: 'positive' | 'negative' | 'neutral';
}
export interface WorldBankLaborMarketSnapshot {
  kind: 'world-bank';
  source: 'World Bank / ILO modelled indicators';
  scope: 'world' | 'country';
  countryCode: string;
  countryName: string;
  indicators: WorldBankIndicator[];
  insights: WorldBankInsight[];
  fetchedAt: string;
  nextRefreshAt: string;
  refreshHours: number;
  stale: boolean;
  lastError: string | null;
  sourceUrl: string;
  referenceNote: string;
}

interface WorldBankRow {
  indicator?: { id?: unknown };
  country?: { value?: unknown };
  date?: unknown;
  value?: unknown;
}
let countryCache: { expiresAt: number; countries: WorldBankCountryOption[] } | null = null;

const FALLBACK_COUNTRIES: WorldBankCountryOption[] = [
  { code: 'USA', name: 'United States' }, { code: 'CAN', name: 'Canada' }, { code: 'MEX', name: 'Mexico' },
  { code: 'GBR', name: 'United Kingdom' }, { code: 'IRL', name: 'Ireland' }, { code: 'DEU', name: 'Germany' },
  { code: 'FRA', name: 'France' }, { code: 'ESP', name: 'Spain' }, { code: 'ITA', name: 'Italy' },
  { code: 'NLD', name: 'Netherlands' }, { code: 'SWE', name: 'Sweden' }, { code: 'NOR', name: 'Norway' },
  { code: 'DNK', name: 'Denmark' }, { code: 'FIN', name: 'Finland' }, { code: 'CHE', name: 'Switzerland' },
  { code: 'POL', name: 'Poland' }, { code: 'CZE', name: 'Czechia' }, { code: 'PRT', name: 'Portugal' },
  { code: 'AUS', name: 'Australia' }, { code: 'NZL', name: 'New Zealand' }, { code: 'JPN', name: 'Japan' },
  { code: 'KOR', name: 'South Korea' }, { code: 'CHN', name: 'China' }, { code: 'IND', name: 'India' },
  { code: 'SGP', name: 'Singapore' }, { code: 'IDN', name: 'Indonesia' }, { code: 'PHL', name: 'Philippines' },
  { code: 'THA', name: 'Thailand' }, { code: 'VNM', name: 'Vietnam' }, { code: 'BRA', name: 'Brazil' },
  { code: 'ARG', name: 'Argentina' }, { code: 'CHL', name: 'Chile' }, { code: 'COL', name: 'Colombia' },
  { code: 'ZAF', name: 'South Africa' }, { code: 'NGA', name: 'Nigeria' }, { code: 'KEN', name: 'Kenya' },
  { code: 'EGY', name: 'Egypt' }, { code: 'TUR', name: 'Türkiye' }, { code: 'SAU', name: 'Saudi Arabia' },
  { code: 'ARE', name: 'United Arab Emirates' }, { code: 'ISR', name: 'Israel' }, { code: 'UKR', name: 'Ukraine' }
];

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetchPinnedPublic(url, {
    headers: { accept: 'application/json', 'user-agent': 'Maxer/0.1 (public labor-market statistics)' },
    signal: AbortSignal.timeout(15000),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('World Bank returned HTTP ' + response.status + '.');
  if (Number(response.headers.get('content-length') ?? 0) > MAX_RESPONSE_BYTES) {
    throw new Error('World Bank response exceeded the 3 MB size limit.');
  }
  const body = await response.text();
  if (Buffer.byteLength(body, 'utf8') > MAX_RESPONSE_BYTES) throw new Error('World Bank response exceeded the 3 MB size limit.');
  return JSON.parse(body) as unknown;
}

function responseRows(payload: unknown): WorldBankRow[] {
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) return [];
  return payload[1].filter((row): row is WorldBankRow => row !== null && typeof row === 'object');
}

export function parseWorldBankCountryOptions(payload: unknown): WorldBankCountryOption[] {
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) return [];
  return payload[1].flatMap((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return [];
    const country = entry as { iso3Code?: unknown; name?: unknown; region?: { id?: unknown } };
    if (typeof country.iso3Code !== 'string' || !/^[A-Z]{3}$/.test(country.iso3Code) ||
      typeof country.name !== 'string' || country.region?.id === 'NA') return [];
    return [{ code: country.iso3Code, name: country.name }];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getWorldBankCountryOptions(): Promise<WorldBankCountryOption[]> {
  if (countryCache && countryCache.expiresAt > Date.now()) return countryCache.countries;
  try {
    const payload = await fetchJson(WORLD_BANK_API + '/country?format=json&per_page=400');
    const countries = parseWorldBankCountryOptions(payload);
    if (countries.length > 100) {
      countryCache = { countries, expiresAt: Date.now() + COUNTRY_CACHE_MS };
      return countries;
    }
  } catch { /* The selector remains usable with its bundled country list while the API is unavailable. */ }
  return FALLBACK_COUNTRIES;
}

export function parseWorldBankIndicators(payload: unknown): Map<string, Array<{ year: number; value: number; countryName: string }>> {
  const grouped = new Map<string, Array<{ year: number; value: number; countryName: string }>>();
  for (const row of responseRows(payload)) {
    const id = typeof row.indicator?.id === 'string' ? row.indicator.id : '';
    const year = typeof row.date === 'string' ? Number(row.date) : NaN;
    if (row.value === null || row.value === undefined) continue;
    const value = typeof row.value === 'number' ? row.value : Number(row.value);
    if (!INDICATORS.some((indicator) => indicator.id === id) || !Number.isInteger(year) ||
      !Number.isFinite(value) || !Number.isFinite(year)) continue;
    const list = grouped.get(id) ?? [];
    list.push({ year, value, countryName: typeof row.country?.value === 'string' ? row.country.value : '' });
    grouped.set(id, list);
  }
  for (const list of grouped.values()) list.sort((a, b) => b.year - a.year);
  return grouped;
}

export function buildWorldBankSnapshot(
  payload: unknown,
  scope: 'world' | 'country',
  countryCode: string,
  countryName: string,
  refreshHours: number
): Omit<WorldBankLaborMarketSnapshot, 'stale' | 'lastError'> {
  const grouped = parseWorldBankIndicators(payload);
  const indicators: WorldBankIndicator[] = [];
  for (const definition of INDICATORS) {
    const rows = grouped.get(definition.id) ?? [];
    const current = rows[0];
    if (!current) continue;
    const previous = rows.find((row) => row.year <= current.year - 4) ?? null;
    indicators.push({
      id: definition.id,
      key: definition.key,
      label: definition.label,
      unit: definition.unit,
      value: current.value,
      year: current.year,
      previousValue: previous?.value ?? null,
      previousYear: previous?.year ?? null,
      change: previous ? Number((current.value - previous.value).toFixed(2)) : null
    });
  }
  if (indicators.length < 3) throw new Error('World Bank returned too few current labor-market indicators for this area.');
  const value = (key: string) => indicators.find((item) => item.key === key);
  const insights: WorldBankInsight[] = [];
  const unemployment = value('unemployment');
  if (unemployment?.change !== null && unemployment?.change !== undefined) {
    const eased = unemployment.change < -0.3;
    const worsened = unemployment.change > 0.3;
    insights.push({
      title: 'Unemployment ' + (eased ? 'has eased' : worsened ? 'has increased' : 'has been broadly stable'),
      detail: unemployment.value.toFixed(1) + '% in ' + unemployment.year +
        (unemployment.previousYear && typeof unemployment.previousValue === 'number' && Number.isFinite(unemployment.previousValue) ? ', compared with ' + unemployment.previousValue.toFixed(1) + '% in ' + unemployment.previousYear : '') +
        '. This is a labor-market utilization signal, not a count of open jobs.',
      direction: eased ? 'positive' : worsened ? 'negative' : 'neutral'
    });
  }
  const employment = value('employmentPopulation');
  if (employment?.change !== null && employment?.change !== undefined) {
    insights.push({
      title: 'Employment coverage ' + (employment.change > 0.3 ? 'has improved' : employment.change < -0.3 ? 'has declined' : 'is broadly stable'),
      detail: 'The employment-to-population ratio is ' + employment.value.toFixed(1) + '% (' + employment.year + '), with a ' +
        (employment.change >= 0 ? '+' : '') + employment.change.toFixed(1) + ' percentage-point change since ' + employment.previousYear + '.',
      direction: employment.change > 0.3 ? 'positive' : employment.change < -0.3 ? 'negative' : 'neutral'
    });
  }
  const youth = value('youthUnemployment');
  if (youth) insights.push({
    title: 'Early-career employment signal',
    detail: 'Youth unemployment is ' + youth.value.toFixed(1) + '% (' + youth.year + '). Use this as context for entry-level competition, not as a measure of vacancies.',
    direction: 'neutral'
  });
  const sector = ['servicesEmployment', 'industryEmployment', 'agricultureEmployment']
    .map((key) => value(key)).filter((item): item is WorldBankIndicator => Boolean(item))
    .sort((a, b) => b.value - a.value)[0];
  if (sector) insights.push({
    title: 'Largest employment sector',
    detail: sector.label.replace('Employment in ', '') + ' accounts for ' + sector.value.toFixed(1) + '% of employment (' + sector.year + ').',
    direction: 'neutral'
  });
  const fetchedAt = new Date().toISOString();
  return {
    kind: 'world-bank',
    source: 'World Bank / ILO modelled indicators',
    scope,
    countryCode,
    countryName,
    indicators,
    insights,
    fetchedAt,
    nextRefreshAt: new Date(Date.now() + refreshHours * 60 * 60 * 1000).toISOString(),
    refreshHours,
    sourceUrl: 'https://data.worldbank.org/indicator/SL.UEM.TOTL.ZS',
    referenceNote: 'Annual labor-market indicators are largely ILO modelled estimates distributed by the World Bank. Latest years differ by indicator and may be revised. These series describe labor-market conditions, not live vacancies or occupation-level forecasts.'
  };
}

export function buildWorldBankIndicatorUrl(scope: 'world' | 'country', requestedCountryCode: string): string {
  const countryCode = scope === 'world' ? 'WLD' : /^[A-Z]{3}$/.test(requestedCountryCode) ? requestedCountryCode : 'USA';
  const indicatorIds = INDICATORS.map((item) => item.id).join(';');
  return WORLD_BANK_API + '/country/' + countryCode.toLowerCase() + '/indicator/' + indicatorIds +
    '?format=json&per_page=1000&mrv=10&source=2';
}

export async function fetchWorldBankLaborMarketSnapshot(
  scope: 'world' | 'country',
  requestedCountryCode: string,
  refreshHours: number
): Promise<Omit<WorldBankLaborMarketSnapshot, 'stale' | 'lastError'>> {
  const countryCode = scope === 'world' ? 'WLD' : /^[A-Z]{3}$/.test(requestedCountryCode) ? requestedCountryCode : 'USA';
  const url = buildWorldBankIndicatorUrl(scope, requestedCountryCode);
  const payload = await fetchJson(url);
  const rows = responseRows(payload);
  const countryName = scope === 'world'
    ? 'World'
    : (typeof rows[0]?.country?.value === 'string' ? rows[0].country.value : countryCode);
  const snapshot = buildWorldBankSnapshot(payload, scope, countryCode, countryName, refreshHours);
  return { ...snapshot, sourceUrl: url };
}

const WORLD_BANK_INDICATOR_CATALOG = INDICATORS.map(({ id, key, label, unit }) => ({ id, key, label, unit }));
