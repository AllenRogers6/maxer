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

  it('normalizes pay-transparency ranges across currencies and pay periods', async () => {
    const { parseCompensationRange } = await import('./pay.js');
    expect(parseCompensationRange('USD 48,000–55,000 per year')).toEqual({
      minCents: 4_800_000, maxCents: 5_500_000, currency: 'USD', period: 'year'
    });
    expect(parseCompensationRange('€ 20–24 per hour')).toEqual({
      minCents: 2000, maxCents: 2400, currency: 'EUR', period: 'hour'
    });
    expect(parseCompensationRange('JPY 6,000,000 to 8,000,000 annually')).toEqual({
      minCents: 600_000_000, maxCents: 800_000_000, currency: 'JPY', period: 'year'
    });
    expect(parseCompensationRange('$18–$22 per hour', 'USD')).toEqual({
      minCents: 1800, maxCents: 2200, currency: 'USD', period: 'hour'
    });
  });

  it('does not invent currency or pay periods for ambiguous compensation text', async () => {
    const { parseCompensationRange } = await import('./pay.js');
    expect(parseCompensationRange('48,000–55,000')).toBeNull();
    expect(parseCompensationRange('$48,000–55,000')).toBeNull();
    expect(parseCompensationRange('USD 50,000–70,000')).toBeNull();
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
