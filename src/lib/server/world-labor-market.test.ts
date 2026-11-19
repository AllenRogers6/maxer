import { describe, expect, it } from 'vitest';
import { buildWorldBankIndicatorUrl, buildWorldBankSnapshot, parseWorldBankCountryOptions, parseWorldBankIndicators } from './world-labor-market.js';

const countryRows = [
  { iso3Code: 'CAN', name: 'Canada', region: { id: 'NAC' } },
  { iso3Code: '', name: 'North America', region: { id: 'NA' } },
  { iso3Code: 'USA', name: 'United States', region: { id: 'NAC' } }
];

const observations = [
  { indicator: { id: 'SL.UEM.TOTL.ZS' }, country: { value: 'Canada' }, date: '2024', value: 6.3 },
  { indicator: { id: 'SL.UEM.TOTL.ZS' }, country: { value: 'Canada' }, date: '2019', value: 5.7 },
  { indicator: { id: 'SL.EMP.TOTL.SP.ZS' }, country: { value: 'Canada' }, date: '2024', value: 61.2 },
  { indicator: { id: 'SL.EMP.TOTL.SP.ZS' }, country: { value: 'Canada' }, date: '2019', value: 60.1 },
  { indicator: { id: 'SL.UEM.1524.ZS' }, country: { value: 'Canada' }, date: '2024', value: 12.4 },
  { indicator: { id: 'SL.SRV.EMPL.ZS' }, country: { value: 'Canada' }, date: '2024', value: 79.1 },
  { indicator: { id: 'SL.IND.EMPL.ZS' }, country: { value: 'Canada' }, date: '2024', value: 18.4 },
  { indicator: { id: 'SL.AGR.EMPL.ZS' }, country: { value: 'Canada' }, date: '2024', value: 2.5 },
  { indicator: { id: 'NOT.A.REAL.INDICATOR' }, country: { value: 'Canada' }, date: '2024', value: 99 }
];

describe('World Bank labor-market data', () => {
  it('queries the WDI source for world and country series', () => {
    const worldUrl = new URL(buildWorldBankIndicatorUrl('world', 'CAN'));
    const countryUrl = new URL(buildWorldBankIndicatorUrl('country', 'CAN'));
    expect(worldUrl.pathname).toContain('/country/wld/indicator/');
    expect(countryUrl.pathname).toContain('/country/can/indicator/');
    expect(worldUrl.searchParams.get('source')).toBe('2');
    expect(worldUrl.searchParams.get('mrv')).toBe('10');
    expect(worldUrl.pathname.split(';')).toHaveLength(7);
  });

  it('filters aggregate rows and returns selectable country codes', () => {
    expect(parseWorldBankCountryOptions([{}, countryRows])).toEqual([
      { code: 'CAN', name: 'Canada' },
      { code: 'USA', name: 'United States' }
    ]);
  });

  it('ignores missing observations rather than treating null as zero', () => {
    const grouped = parseWorldBankIndicators([{}, [
      ...observations,
      { indicator: { id: 'SL.UEM.TOTL.ZS' }, country: { value: 'Canada' }, date: '2025', value: null }
    ]]);
    expect(grouped.get('SL.UEM.TOTL.ZS')?.[0]).toMatchObject({ year: 2024, value: 6.3 });
  });

  it('groups only supported indicators and sorts observations by year', () => {
    const grouped = parseWorldBankIndicators([{}, observations]);
    expect(grouped.get('SL.UEM.TOTL.ZS')).toEqual([
      { year: 2024, value: 6.3, countryName: 'Canada' },
      { year: 2019, value: 5.7, countryName: 'Canada' }
    ]);
    expect(grouped.has('NOT.A.REAL.INDICATOR')).toBe(false);
  });

  it('generates country insights from current and historical labor indicators', () => {
    const snapshot = buildWorldBankSnapshot([{}, observations], 'country', 'CAN', 'Canada', 24);
    expect(snapshot).toMatchObject({
      kind: 'world-bank',
      scope: 'country',
      countryCode: 'CAN',
      countryName: 'Canada'
    });
    expect(snapshot.indicators.find((item) => item.key === 'unemployment')).toMatchObject({
      value: 6.3, year: 2024, previousValue: 5.7, previousYear: 2019, change: 0.6
    });
    expect(snapshot.insights.some((item) => item.title === 'Unemployment has increased')).toBe(true);
    expect(snapshot.insights.some((item) => item.title === 'Early-career employment signal')).toBe(true);
  });

  it('rejects a selection without enough indicator coverage', () => {
    expect(() => buildWorldBankSnapshot([{}, observations.slice(0, 1)], 'world', 'WLD', 'World', 24))
      .toThrow('World Bank returned too few current labor-market indicators');
  });
});
