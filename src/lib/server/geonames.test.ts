import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveLocationCoordinates } from './geo.js';

const originalGeoNamesPath = process.env.MAXER_GEONAMES_CITIES_FILE;
let directory: string | undefined;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'maxer-geonames-'));
  const rows = [
    ['123', 'Seattle', 'Seattle', '', '47.6062', '-122.3321', 'P', 'PPLA', 'US', '', 'WA'],
    ...Array.from({ length: 120 }, (_, index) => [
      String(1000 + index), 'Testville ' + index, 'Testville ' + index, '',
      String(30 + index / 100), String(-100 - index / 100), 'P', 'PPL', 'US', '', 'MN'
    ])
  ].map((fields) => fields.join('\t'));
  const path = join(directory, 'cities15000.txt');
  writeFileSync(path, rows.join('\n') + '\n');
  process.env.MAXER_GEONAMES_CITIES_FILE = path;
});

afterAll(() => {
  if (originalGeoNamesPath === undefined) delete process.env.MAXER_GEONAMES_CITIES_FILE;
  else process.env.MAXER_GEONAMES_CITIES_FILE = originalGeoNamesPath;
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe('offline GeoNames city resolver', () => {
  it('resolves a city and US state suffix from the local GeoNames file', () => {
    expect(resolveLocationCoordinates('Seattle, WA')).toEqual({
      latitude: 47.6062,
      longitude: -122.3321
    });
  });

  it('does not geocode an unknown city without a recognized country or state', () => {
    expect(resolveLocationCoordinates('NoSuchCity, ZZ')).toBeNull();
  });
});
