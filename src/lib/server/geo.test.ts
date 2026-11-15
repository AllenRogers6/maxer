import { describe, expect, it } from 'vitest';
import {
  distanceMiles,
  nearbyUsPostalCodes,
  geographicReferenceCounts,
  isRemoteLocation,
  normalizeUsZip,
  resolveLocationCoordinates,
  resolveSearchOrigin
} from './geo.js';

describe('offline geographic reference data', () => {
  it('loads the complete U.S. ZCTA and supported Minnesota city datasets', () => {
    const counts = geographicReferenceCounts();
    expect(counts.zipCentroids).toBeGreaterThan(30000);
    expect(counts.mnCityCentroids).toBeGreaterThanOrEqual(40);
  });

  it('recognizes explicit ZIP and ZIP+4 values without interpreting dates or phone numbers as ZIPs', () => {
    expect(normalizeUsZip('55420')).toBe('55420');
    expect(normalizeUsZip('55420-1234')).toBe('55420');
    expect(normalizeUsZip('Bloomington, MN 55420')).toBe('55420');
    expect(normalizeUsZip('2024-01-15')).toBeNull();
    expect(normalizeUsZip('612-555-1234')).toBeNull();
    expect(normalizeUsZip('Suite 200, 123 Main Street')).toBeNull();
  });

  it('resolves postal and supported city locations offline', () => {
    expect(resolveLocationCoordinates('Bloomington, MN')).not.toBeNull();
    expect(resolveLocationCoordinates('St. Paul, Minnesota')).not.toBeNull();
    expect(resolveLocationCoordinates('Minneapolis, MN 55420')).toEqual(
      resolveLocationCoordinates('55420')
    );
    expect(resolveSearchOrigin('55420', 'Minneapolis–Saint Paul, MN')).not.toBeNull();
  });

  it('leaves unsupported ZIPs, states, and ambiguous locations unresolved', () => {
    expect(resolveLocationCoordinates('Des Moines, IA')).toBeNull();
    expect(resolveLocationCoordinates('Minneapolis–Saint Paul, MN')).not.toBeNull();
    expect(resolveLocationCoordinates('612-555-1234')).toBeNull();
  });

  it('resolves the default Twin Cities search area to a metro center', () => {
    expect(resolveSearchOrigin(null, 'Minneapolis–Saint Paul, MN')).not.toBeNull();
  });

  it('recognizes only explicit remote-only location labels', () => {
    expect(isRemoteLocation('Remote')).toBe(true);
    expect(isRemoteLocation('US-Remote')).toBe(true);
    expect(isRemoteLocation('Remote in United States')).toBe(true);
    expect(isRemoteLocation('Seattle, San Francisco')).toBe(false);
    expect(isRemoteLocation('London')).toBe(false);
  });

  it('expands a search ZIP into nearby ZIP codes within the saved radius', () => {
    const nearby = nearbyUsPostalCodes('55420', 'Bloomington, MN', 25, 3);
    expect(nearby[0]).toBe('55420');
    expect(nearby).toHaveLength(3);
    expect(nearby.every((zip) => /^\\d{5}$/.test(zip))).toBe(true);
    expect(new Set(nearby).size).toBe(nearby.length);
  });

  it('returns no nearby ZIPs when the search origin is not resolvable', () => {
    expect(nearbyUsPostalCodes(null, 'Unknown Place, ZZ', 25)).toEqual([]);
  });

  it('calculates great-circle distances in miles', () => {
    const minneapolis = resolveLocationCoordinates('Minneapolis, MN');
    const duluth = resolveLocationCoordinates('Duluth, MN');
    if (!minneapolis || !duluth) throw new Error('Expected Census city coordinates to resolve.');
    expect(distanceMiles(minneapolis, minneapolis)).toBe(0);
    expect(distanceMiles(minneapolis, duluth)).toBeGreaterThan(130);
    expect(distanceMiles(minneapolis, duluth)).toBeLessThan(140);
  });
});
