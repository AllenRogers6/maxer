import { existsSync, readFileSync, statSync } from 'node:fs';
import { recordException } from './diagnostics.js';
import { resolve } from 'node:path';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

let zipCentroids: Map<string, Coordinates> | undefined;
let mnCityCentroids: Map<string, Coordinates> | undefined;
let geoNamesCentroids: Map<string, Coordinates> | undefined;

function parseCoordinates(latitude: string, longitude: string): Coordinates | null {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
}

function loadZipCentroids(): Map<string, Coordinates> {
  const points = new Map<string, Coordinates>();
  try {
    const rows = readFileSync(resolve(process.cwd(), 'data/zip-centroids.csv'), 'utf8').trim().split(/\r?\n/);
    if (rows.shift() !== 'zip,lat,lng') throw new Error('Unexpected ZIP centroid header.');
    for (const row of rows) {
      const [zip, latitude, longitude] = row.split(',');
      if (!zip || !/^\d{5}$/.test(zip) || !latitude || !longitude) continue;
      const point = parseCoordinates(latitude, longitude);
      if (point) points.set(zip, point);
    }
    if (points.size < 30000) throw new Error('ZIP centroid dataset is incomplete.');
  } catch (error) {
    recordException(error, {
      scope: 'system',
      level: 'warn',
      event: 'geodata.zip_centroids.unavailable',
      details: { dataset: 'zip-centroids' }
    });
    points.clear();
  }
  return points;
}

function loadMinnesotaCityCentroids(): Map<string, Coordinates> {
  const points = new Map<string, Coordinates>();
  try {
    const rows = readFileSync(resolve(process.cwd(), 'data/mn-city-centroids.csv'), 'utf8').trim().split(/\r?\n/);
    if (rows.shift() !== 'city,state,lat,lng') throw new Error('Unexpected Minnesota city centroid header.');
    for (const row of rows) {
      const [city, state, latitude, longitude] = row.split(',');
      if (!city || state !== 'MN' || !latitude || !longitude) continue;
      const point = parseCoordinates(latitude, longitude);
      if (point) points.set(normalizeCityName(city), point);
    }
    if (points.size < 30) throw new Error('Minnesota city centroid dataset is incomplete.');
  } catch (error) {
    recordException(error, {
      scope: 'system',
      level: 'warn',
      event: 'geodata.mn_city_centroids.unavailable',
      details: { dataset: 'mn-city-centroids' }
    });
    points.clear();
  }
  return points;
}

function getZipCentroids(): Map<string, Coordinates> {
  zipCentroids ??= loadZipCentroids();
  return zipCentroids;
}

function getMinnesotaCityCentroids(): Map<string, Coordinates> {
  mnCityCentroids ??= loadMinnesotaCityCentroids();
  return mnCityCentroids;
}

const US_STATE_CODES = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA',
  'ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK',
  'OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC'
]);

function getCountryCode(value: string): string | null {
  const normalized = normalizeCityName(value);
  const countries: Record<string, string> = {
    us: 'US', usa: 'US', 'united states': 'US', canada: 'CA',
    uk: 'GB', 'united kingdom': 'GB', 'great britain': 'GB',
    australia: 'AU', 'new zealand': 'NZ',
    ireland: 'IE', germany: 'DE', france: 'FR', india: 'IN', mexico: 'MX',
    singapore: 'SG', japan: 'JP', netherlands: 'NL', spain: 'ES'
  };
  return countries[normalized] ?? (US_STATE_CODES.has(normalized.toUpperCase()) ? 'US' : null);
}

function loadGeoNamesCentroids(): Map<string, Coordinates> {
  const points = new Map<string, Coordinates>();
  const path = process.env.MAXER_GEONAMES_CITIES_FILE || resolve(process.cwd(), 'data/geonames-cities15000.txt');
  try {
    if (!existsSync(path)) return points;
    const size = statSync(path).size;
    if (!Number.isSafeInteger(size) || size < 1024 || size > 100 * 1024 * 1024) {
      throw new Error('GeoNames city dataset exceeded its size bounds.');
    }
    const rows = readFileSync(path, 'utf8').split(/\r?\n/);
    for (const row of rows) {
      if (!row) continue;
      const fields = row.split('\t');
      const name = fields[2] || fields[1];
      const latitude = fields[4];
      const longitude = fields[5];
      const country = fields[8];
      const admin1 = fields[10] || '';
      if (!name || !latitude || !longitude || !country || fields[6] !== 'P') continue;
      const point = parseCoordinates(latitude, longitude);
      if (!point) continue;
      const city = normalizeCityName(name);
      if (!city) continue;
      points.set(city + '|' + country.toUpperCase() + '|' + admin1.toUpperCase(), point);
      if (!points.has(city + '|' + country.toUpperCase())) points.set(city + '|' + country.toUpperCase(), point);
    }
    if (points.size < 100) throw new Error('GeoNames city dataset contained too few populated-place records.');
  } catch (error) {
    recordException(error, {
      scope: 'system',
      level: 'warn',
      event: 'geodata.geonames.unavailable',
      details: { dataset: 'geonames-cities15000' }
    });
    points.clear();
  }
  return points;
}

function getGeoNamesCentroids(): Map<string, Coordinates> {
  geoNamesCentroids ??= loadGeoNamesCentroids();
  return geoNamesCentroids;
}

function resolveGeoNamesCity(value: string): Coordinates | null {
  const parts = value.trim().replace(/\([^)]*\)/g, '').split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const region = parts.at(-1);
  const cityPart = parts[0];
  if (!region || !cityPart) return null;
  const country = getCountryCode(region);
  if (!country) return null;
  const adminPart = parts.length >= 3 ? parts.at(-2) : undefined;
  const admin = country === 'US' && US_STATE_CODES.has(normalizeCityName(region).toUpperCase())
    ? normalizeCityName(region).toUpperCase()
    : adminPart?.toUpperCase() ?? '';
  const city = normalizeCityName(cityPart);
  const points = getGeoNamesCentroids();
  return (admin ? points.get(city + '|' + country + '|' + admin) : undefined)
    ?? points.get(city + '|' + country)
    ?? null;
}

function normalizeCityName(value: string): string {
  return value.toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/\bst\b/g, 'saint')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeUsZip(value: string | null | undefined): string | null {
  if (!value) return null;
  const input = value.trim();
  const exact = /^(\d{5})(?:-\d{4})?$/.exec(input);
  if (exact?.[1]) return exact[1];

  const stateAndZip = /(?:^|[,\s])(?:[A-Z]{2})\s+(\d{5})(?:-\d{4})?\s*$/i.exec(input);
  return stateAndZip?.[1] ?? null;
}

function resolveMinnesotaCity(value: string): Coordinates | null {
  const input = value.trim().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ');
  const state = /^(.*?)(?:,\s*|\s+)(?:MN|MINNESOTA)(?:,?\s*(?:US|USA|UNITED STATES))?$/i.exec(input);
  if (!state?.[1]) return null;
  const city = normalizeCityName(state[1].split(',').at(-1)?.trim() ?? '');
  if (!city) return null;
  const points = getMinnesotaCityCentroids();
  if (city === 'minneapolis saint paul' || city === 'twin cities') {
    const minneapolis = points.get('minneapolis');
    const saintPaul = points.get('saint paul');
    if (minneapolis && saintPaul) {
      return {
        latitude: (minneapolis.latitude + saintPaul.latitude) / 2,
        longitude: (minneapolis.longitude + saintPaul.longitude) / 2
      };
    }
  }
  return points.get(city) ?? null;
}

export function isRemoteLocation(value: string | null | undefined): boolean {
  if (!value?.trim()) return false;
  const normalized = value.toLowerCase()
    .replace(/[()[\]]/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return /^(?:us[- ]?)?remote(?:\s*(?:-|,)?\s*(?:us|u\.s\.|usa|united states))?$/.test(normalized)
    || /^remote\s+(?:in|within)\s+(?:the\s+)?(?:us|u\.s\.|usa|united states)$/.test(normalized);
}

export function resolveLocationCoordinates(value: string | null | undefined): Coordinates | null {
  if (!value?.trim()) return null;
  const zip = normalizeUsZip(value);
  if (zip) {
    const point = getZipCentroids().get(zip);
    if (point) return point;
  }
  return resolveMinnesotaCity(value) ?? resolveGeoNamesCity(value);
}

export function resolveSearchOrigin(postalCode: string | null, locationLabel: string): Coordinates | null {
  const zip = normalizeUsZip(postalCode);
  if (zip) {
    const point = getZipCentroids().get(zip);
    if (point) return point;
  }
  return resolveLocationCoordinates(locationLabel);
}

export function nearbyUsPostalCodes(
  postalCode: string | null,
  locationLabel: string,
  radiusMiles: number,
  limit = 3
): string[] {
  const origin = resolveSearchOrigin(postalCode, locationLabel);
  if (!origin) return [];
  const radius = Math.max(1, Math.min(150, Number.isFinite(radiusMiles) ? radiusMiles : 25));
  const safeLimit = Math.max(1, Math.min(5, Math.floor(limit)));
  const requestedZip = normalizeUsZip(postalCode) ?? normalizeUsZip(locationLabel);
  const centerZip = requestedZip && getZipCentroids().has(requestedZip) ? requestedZip : null;
  const nearby = [...getZipCentroids().entries()]
    .map(([zip, coordinates]) => ({ zip, distance: distanceMiles(origin, coordinates) }))
    .filter((item) => item.distance <= radius && item.zip !== centerZip)
    .toSorted((a, b) => a.distance - b.distance || a.zip.localeCompare(b.zip))
    .slice(0, Math.max(0, safeLimit - (centerZip ? 1 : 0)))
    .map((item) => item.zip);
  return [...(centerZip ? [centerZip] : []), ...nearby].slice(0, safeLimit);
}

function degreesToRadians(degrees: number): number {
  return degrees * Math.PI / 180;
}

export function distanceMiles(origin: Coordinates, destination: Coordinates): number {
  const latitudeDelta = degreesToRadians(destination.latitude - origin.latitude);
  const longitudeDelta = degreesToRadians(destination.longitude - origin.longitude);
  const originLatitude = degreesToRadians(origin.latitude);
  const destinationLatitude = degreesToRadians(destination.latitude);
  const rawA = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(originLatitude) * Math.cos(destinationLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  const a = Math.max(0, Math.min(1, rawA));
  return 3958.7613 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function distanceFromSearchOrigin(
  locationText: string | null,
  postalCode: string | null,
  locationLabel: string,
): number | null {
  const origin = resolveSearchOrigin(postalCode, locationLabel);
  const destination = resolveLocationCoordinates(locationText);
  return origin && destination ? distanceMiles(origin, destination) : null;
}

export function geographicReferenceCounts(): { zipCentroids: number; mnCityCentroids: number; geoNamesCities: number } {
  return {
    zipCentroids: getZipCentroids().size,
    mnCityCentroids: getMinnesotaCityCentroids().size,
    geoNamesCities: getGeoNamesCentroids().size
  };
}
