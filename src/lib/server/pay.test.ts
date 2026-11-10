import { describe, expect, it } from 'vitest';
import { parseHourlyPayRange } from './pay.js';

describe('parseHourlyPayRange', () => {
  it('parses explicit dollar ranges per hour', () => {
    expect(parseHourlyPayRange('Pay range: $18-$22 per hour')).toEqual({
      minCents: 1800,
      maxCents: 2200
    });
  });

  it('parses decimal ranges with an hourly suffix', () => {
    expect(parseHourlyPayRange('Compensation $18.50 to $22.75/hr')).toEqual({
      minCents: 1850,
      maxCents: 2275
    });
  });

  it('parses ranges that use an en dash and a shared currency symbol', () => {
    expect(parseHourlyPayRange('Starting pay $19.25–21.50 an hour')).toEqual({
      minCents: 1925,
      maxCents: 2150
    });
  });

  it('does not interpret annual salaries as hourly pay', () => {
    expect(parseHourlyPayRange('Salary range: $45,000-$55,000 per year')).toBeNull();
  });

  it('ignores isolated dollar amounts and signing bonuses', () => {
    expect(parseHourlyPayRange('Starting at $20')).toBeNull();
    expect(parseHourlyPayRange('Includes a $500 sign-on bonus')).toBeNull();
  });

  it('rejects descending or implausible hourly ranges', () => {
    expect(parseHourlyPayRange('Pay range $25-$20 hourly')).toBeNull();
    expect(parseHourlyPayRange('Pay range $18-$1200 hourly')).toBeNull();
  });
});
