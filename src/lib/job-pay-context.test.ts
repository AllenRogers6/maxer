import { describe, expect, it } from 'vitest';
import { buildJobPayContext, findExactBlsOccupation } from './job-pay-context.js';
import type { JobSalary } from './job-content.js';

const salary = (input: Partial<JobSalary> & Pick<JobSalary, 'min' | 'max' | 'currency' | 'period'>): JobSalary => ({
  min: input.min,
  max: input.max,
  currency: input.currency,
  period: input.period,
  ...(input.currencyExplicit === undefined ? {} : { currencyExplicit: input.currencyExplicit }),
  raw: input.raw ?? 'fixture salary',
  bonus: input.bonus ?? false,
  equity: input.equity ?? false,
  confidence: input.confidence ?? 0.9
});

describe('job pay context', () => {
  it('annualizes known periods and derives a full-time hourly equivalent', () => {
    const context = buildJobPayContext({
      structured: { minCents: 2000, maxCents: 2400, currency: 'USD', period: 'hour' },
      extracted: []
    });
    expect(context.ranges[0]).toMatchObject({
      annualizedMinCents: 4_160_000,
      annualizedMaxCents: 4_992_000,
      hourlyEquivalentMinCents: 2000,
      hourlyEquivalentMaxCents: 2400,
      annualizationBasis: '2,080 paid hours per year'
    });
  });

  it('supports daily, weekly, monthly, and annual amounts without changing the source figures', () => {
    const context = buildJobPayContext({
      structured: { minCents: null, maxCents: null, currency: null, period: null },
      extracted: [
        salary({ min: 200, max: 220, currency: 'USD', period: 'day' }),
        salary({ min: 1000, max: 1200, currency: 'USD', period: 'week' }),
        salary({ min: 4000, max: 5000, currency: 'USD', period: 'month' }),
        salary({ min: 60000, max: 70000, currency: 'USD', period: 'year' })
      ]
    });
    expect(context.ranges.map((range) => [range.annualizedMinCents, range.annualizedMaxCents])).toEqual([
      [5_200_000, 5_720_000],
      [5_200_000, 6_240_000],
      [4_800_000, 6_000_000],
      [6_000_000, 7_000_000]
    ]);
  });

  it('does not annualize or benchmark a description range with an ambiguous dollar symbol', () => {
    const context = buildJobPayContext({
      structured: { minCents: null, maxCents: null, currency: null, period: null },
      extracted: [salary({
        min: 30, max: 35, currency: 'USD', currencyExplicit: false, period: 'hour',
        raw: '$30–$35 per hour'
      })],
      benchmark: {
        title: 'Software Developers',
        soc: '15-1252',
        medianAnnualWage: 130000,
        annualOpenings: 1,
        growthPercent: 1,
        publishedAt: '2026-08-27',
        employmentReferencePeriod: 'May 2025',
        stale: false
      }
    });
    expect(context.ranges[0]).toMatchObject({
      currency: null,
      annualizedMinCents: null,
      annualizedMaxCents: null
    });
    expect(context.comparison).toBeNull();
  });

  it('does not annualize ambiguous periods or convert non-USD currencies', () => {
    const context = buildJobPayContext({
      structured: { minCents: 2500, maxCents: 3000, currency: 'CAD', period: 'hour' },
      extracted: [salary({ min: 60000, max: 70000, currency: 'USD', period: 'unknown' })]
    });
    expect(context.ranges[0]).toMatchObject({
      currency: 'CAD',
      annualizedMinCents: 5_200_000
    });
    expect(context.ranges[1]).toMatchObject({
      annualizedMinCents: null,
      annualizedMaxCents: null
    });
    expect(context.comparison).toBeNull();
  });

  it('compares clean base pay against a BLS median and categorizes a below-median range', () => {
    const context = buildJobPayContext({
      structured: { minCents: 5000, maxCents: 6000, currency: 'USD', period: 'hour' },
      extracted: [],
      benchmark: {
        title: 'Software Developers',
        soc: '15-1252',
        medianAnnualWage: 130000,
        annualOpenings: 129200,
        growthPercent: 15,
        publishedAt: '2026-08-27',
        employmentReferencePeriod: 'May 2025',
        stale: false
      }
    });
    expect(context.comparison).toMatchObject({
      position: 'below',
      differencePercent: -12,
      midpointAnnualCents: 11_440_000
    });
  });

  it('does not compare bonus or equity-heavy ranges as base wages', () => {
    const context = buildJobPayContext({
      structured: { minCents: null, maxCents: null, currency: null, period: null },
      extracted: [salary({
        min: 100000, max: 150000, currency: 'USD', period: 'year',
        bonus: true, equity: true
      })],
      benchmark: {
        title: 'Software Developers',
        soc: '15-1252',
        medianAnnualWage: 130000,
        annualOpenings: 1,
        growthPercent: 1,
        publishedAt: '2026-08-27',
        employmentReferencePeriod: 'May 2025',
        stale: false
      }
    });
    expect(context.comparison).toBeNull();
  });

  it('rejects invalid ranges and exact-title matching does not guess from partial titles', () => {
    const invalid = buildJobPayContext({
      structured: { minCents: 5000, maxCents: 4000, currency: 'USD', period: 'hour' },
      extracted: [salary({ min: 22, max: 18, currency: 'USD', period: 'hour' })]
    });
    expect(invalid.ranges).toEqual([]);
    const occupations = [
      { title: 'Computer User Support Specialists', soc: '15-1232' },
      { title: 'Software Developers', soc: '15-1252' }
    ];
    expect(findExactBlsOccupation('software developers', occupations)?.soc).toBe('15-1252');
    expect(findExactBlsOccupation('Senior Software Developer', occupations)).toBeNull();
  });

  it('keeps an exact BLS occupation context when its median wage is unavailable', () => {
    const benchmark = {
      title: 'Computer User Support Specialists',
      soc: '15-1232',
      medianAnnualWage: null,
      annualOpenings: 50500,
      growthPercent: 2,
      publishedAt: '2026-08-27',
      employmentReferencePeriod: 'May 2025',
      stale: true
    };
    const context = buildJobPayContext({
      structured: { minCents: null, maxCents: null, currency: null, period: null },
      extracted: [],
      benchmark
    });
    expect(context.benchmark).toEqual(benchmark);
    expect(context.comparison).toBeNull();
  });
});
