import type { JobSalary } from './job-content.js';

type JobPayPeriod = 'hour' | 'day' | 'week' | 'month' | 'year' | 'unknown';

export interface JobPayBenchmark {
  title: string;
  soc: string;
  medianAnnualWage: number | null;
  annualOpenings: number;
  growthPercent: number | null;
  publishedAt: string;
  employmentReferencePeriod: string;
  stale: boolean;
  sourceUrl?: string;
}

interface JobPayRangeInput {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: JobPayPeriod;
  source: 'structured' | 'description';
  raw?: string;
  confidence?: number;
  bonus?: boolean;
  equity?: boolean;
}

export interface NormalizedJobPayRange extends JobPayRangeInput {
  annualizedMinCents: number | null;
  annualizedMaxCents: number | null;
  hourlyEquivalentMinCents: number | null;
  hourlyEquivalentMaxCents: number | null;
  annualizationBasis: string | null;
}

export interface JobPayContext {
  ranges: NormalizedJobPayRange[];
  benchmark: JobPayBenchmark | null;
  comparison: {
    position: 'below' | 'overlaps' | 'above';
    differencePercent: number;
    midpointAnnualCents: number;
  } | null;
}

const ANNUALIZATION: Record<Exclude<JobPayPeriod, 'unknown'>, { factor: number; basis: string }> = {
  hour: { factor: 2080, basis: '2,080 paid hours per year' },
  day: { factor: 260, basis: '260 paid workdays per year' },
  week: { factor: 52, basis: '52 paid weeks per year' },
  month: { factor: 12, basis: '12 months per year' },
  year: { factor: 1, basis: 'Annual amount' }
};

function validAmount(value: number | null): value is number {
  return value === null || (Number.isFinite(value) && value >= 0 && value <= 1_000_000_000);
}

function normalizedCurrency(value: string | null): string | null {
  const currency = value?.trim().toUpperCase() ?? '';
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function annualize(
  value: number | null,
  period: JobPayPeriod
): number | null {
  if (value === null || period === 'unknown') return null;
  return Math.round(value * ANNUALIZATION[period].factor);
}

function normalizeRange(input: JobPayRangeInput): NormalizedJobPayRange {
  const currency = normalizedCurrency(input.currency);
  const supportedPeriod = input.period !== 'unknown' ? input.period : null;
  const annualizedMinCents = currency && supportedPeriod ? annualize(input.min, supportedPeriod) : null;
  const annualizedMaxCents = currency && supportedPeriod ? annualize(input.max, supportedPeriod) : null;

  return {
    ...input,
    currency,
    annualizedMinCents,
    annualizedMaxCents,
    hourlyEquivalentMinCents: annualizedMinCents === null ? null : Math.round(annualizedMinCents / 2080),
    hourlyEquivalentMaxCents: annualizedMaxCents === null ? null : Math.round(annualizedMaxCents / 2080),
    annualizationBasis: currency && supportedPeriod ? ANNUALIZATION[supportedPeriod].basis : null
  };
}

function sameRange(left: JobPayRangeInput, right: JobPayRangeInput): boolean {
  return left.min === right.min && left.max === right.max &&
    left.currency?.toUpperCase() === right.currency?.toUpperCase() &&
    left.period === right.period && left.bonus === right.bonus && left.equity === right.equity;
}

function comparisonRange(ranges: NormalizedJobPayRange[]): NormalizedJobPayRange | null {
  return ranges.find((range) =>
    range.source === 'structured' && range.currency === 'USD' &&
    !range.bonus && !range.equity &&
    range.annualizedMinCents !== null && range.annualizedMaxCents !== null
  ) ?? ranges.find((range) =>
    range.source === 'description' && range.currency === 'USD' &&
    !range.bonus && !range.equity &&
    range.annualizedMinCents !== null && range.annualizedMaxCents !== null
  ) ?? null;
}

/**
 * Converts only explicit pay periods to comparable annual amounts.
 * Hourly/day/week estimates use a conventional full-time calendar, not the
 * employer's promised hours or paid weeks. No currency conversion is applied.
 */
export function buildJobPayContext(input: {
  structured: {
    minCents: number | null;
    maxCents: number | null;
    currency: string | null;
    period: string | null;
  };
  extracted: JobSalary[];
  benchmark?: JobPayBenchmark | null;
}): JobPayContext {
  const ranges: JobPayRangeInput[] = [];
  const periodValue = (input.structured.period ?? '').toLowerCase();
  const periodAliases: Record<string, JobPayPeriod> = {
    hourly: 'hour', daily: 'day', weekly: 'week', monthly: 'month',
    annual: 'year', annually: 'year', annum: 'year'
  };
  const structuredPeriod = periodAliases[periodValue] ?? periodValue;
  const supportedPeriods = ['hour', 'day', 'week', 'month', 'year'];
  const structured: JobPayRangeInput = {
    min: input.structured.minCents,
    max: input.structured.maxCents,
    currency: input.structured.currency,
    period: supportedPeriods.includes(structuredPeriod)
      ? structuredPeriod as JobPayPeriod
      : 'unknown',
    source: 'structured',
    raw: 'Structured posting pay',
    bonus: false,
    equity: false
  };
  if ((structured.min !== null || structured.max !== null) &&
      validAmount(structured.min) && validAmount(structured.max) &&
      (structured.min === null || structured.max === null || structured.max >= structured.min)) {
    ranges.push(structured);
  }

  for (const salary of input.extracted.slice(0, 10)) {
    if ((!validAmount(salary.min) || !validAmount(salary.max)) ||
        (salary.min === null && salary.max === null) ||
        (salary.min !== null && salary.max !== null && salary.max < salary.min)) continue;
    const extracted: JobPayRangeInput = {
      min: salary.min === null ? null : Math.round(salary.min * 100),
      max: salary.max === null ? null : Math.round(salary.max * 100),
      currency: salary.currencyExplicit === false ? null : salary.currency,
      period: salary.period,
      source: 'description',
      raw: salary.raw,
      confidence: salary.confidence,
      bonus: salary.bonus,
      equity: salary.equity
    };
    if (!ranges.some((range) => sameRange(range, extracted))) ranges.push(extracted);
  }

  const normalizedRanges = ranges.map(normalizeRange);
  const benchmark = input.benchmark ?? null;
  const selected = comparisonRange(normalizedRanges);
  let comparison: JobPayContext['comparison'] = null;

  if (benchmark && benchmark.medianAnnualWage !== null && benchmark.medianAnnualWage > 0 &&
      selected && selected.annualizedMinCents !== null && selected.annualizedMaxCents !== null) {
    const medianCents = Math.round(benchmark.medianAnnualWage * 100);
    const min = selected.annualizedMinCents;
    const max = selected.annualizedMaxCents;
    const midpointAnnualCents = Math.round((min + max) / 2);
    comparison = {
      position: max < medianCents ? 'below' : min > medianCents ? 'above' : 'overlaps',
      differencePercent: Math.round(((midpointAnnualCents - medianCents) / medianCents) * 1000) / 10,
      midpointAnnualCents
    };
  }

  return { ranges: normalizedRanges, benchmark, comparison };
}

/**
 * BLS comparisons are attached only when a normalized title matches exactly.
 * A fuzzy match could compare unlike occupations and mislead a pay decision.
 */
function normalizeExactOccupationTitle(value: string): string {
  return value.normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function findExactBlsOccupation<T extends { title: string }>(
  jobTitle: string,
  occupations: T[]
): T | null {
  const target = normalizeExactOccupationTitle(jobTitle);
  if (!target) return null;
  return occupations.find((occupation) => normalizeExactOccupationTitle(occupation.title) === target) ?? null;
}
