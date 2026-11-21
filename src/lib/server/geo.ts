import { readFileSync } from 'node:fs';
import { recordException } from './diagnostics.js';
import { resolve } from 'node:path';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

let zipCentroids: Map<string, Coordinates> | undefined;
let mnCityCentroids: Map<string, Coordinates> | undefined;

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
  return resolveMinnesotaCity(value);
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
    .sort((a, b) => a.distance - b.distance || a.zip.localeCompare(b.zip))
    .slice(0, Math.max(0, safeLimit - (centerZip ? 1 : 0)))
    .map((item) => item.zip);
  return [...(centerZip ? [centerZip] : []), ...nearby].slice(0, safeLimit);
}

export function distanceMiles(origin: Coordinates, destination: Coordinates): number {
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = toRadians(destination.latitude - origin.latitude);
  const longitudeDelta = toRadians(destination.longitude - origin.longitude);
  const originLatitude = toRadians(origin.latitude);
  const destinationLatitude = toRadians(destination.latitude);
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

export function geographicReferenceCounts(): { zipCentroids: number; mnCityCentroids: number } {
  return {
    zipCentroids: getZipCentroids().size,
    mnCityCentroids: getMinnesotaCityCentroids().size,
  };
}
