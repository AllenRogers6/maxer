import { describe, expect, it } from 'vitest';
import { canonicalJobKey, scoreJob } from './jobs.js';

const job = {
  title: 'Entry Level Warehouse Associate',
  employerName: 'Example Logistics',
  locationText: 'Bloomington, MN',
  employmentType: 'fulltime',
  employmentRelationship: null,
  workArrangement: null,
  descriptionText: 'No experience required. Training provided. High school diploma or GED accepted.',
  postedAt: new Date().toISOString()
};

const preferences = {
  locationLabel: 'Minneapolis–Saint Paul, MN',
  postalCode: '55420',
  radiusMiles: 25,
  employmentTypes: ['fulltime', 'parttime'],
  includeRemote: false,
  includeContract: false,
  minimumPayCents: null,
  searchQuery: '',
  targetTitles: [],
  requiredKeywords: [],
  preferredKeywords: [],
  excludedKeywords: [],
  maxPostingAgeDays: null
};

describe('job normalization', () => {
  it('creates stable keys despite case and punctuation differences', () => {
    expect(canonicalJobKey('Example, Inc.', 'Warehouse Associate!', 'Bloomington, MN'))
      .toBe(canonicalJobKey('example inc', 'warehouse associate', 'Bloomington MN'));
  });

  it('normalizes diacritics in employer and title keys', () => {
    expect(canonicalJobKey('Café Logistics', 'Warehouse Associate', 'Bloomington, MN'))
      .toBe(canonicalJobKey('Cafe Logistics', 'Warehouse Associate', 'Bloomington, MN'));
  });

  it('keeps jobs without a known location separate when their source identifiers differ', () => {
    expect(canonicalJobKey('Example Logistics', 'Warehouse Associate', null, 'greenhouse:101'))
      .not.toBe(canonicalJobKey('Example Logistics', 'Warehouse Associate', null, 'lever:202'));
  });
});

describe('job scoring', () => {
  it('rewards entry-level language and a preferred employment type', () => {
    const result = scoreJob(job, preferences);
    expect(result.excluded).toBe(false);
    expect(result.score).toBeGreaterThanOrEqual(75);
    expect(result.reasons).toContain('Entry-level or training language is present');
  });

  it('excludes explicitly unpaid work', () => {
    const result = scoreJob({ ...job, descriptionText: 'Unpaid volunteer position.' }, preferences);
    expect(result.excluded).toBe(true);
    expect(result.exclusionReason).toBe('Unpaid work');
  });

  it('does not exclude jobs when their employment relationship is unknown', () => {
    const result = scoreJob({ ...job, employmentType: null, employmentRelationship: null }, preferences);
    expect(result.excluded).toBe(false);
    expect(result.breakdown.stability).toBe(6);
  });

  it('excludes identified temporary roles by default', () => {
    const result = scoreJob({ ...job, descriptionText: 'Temporary seasonal role.' }, preferences);
    expect(result.excluded).toBe(true);
    expect(result.exclusionReason).toBe('Temporary or seasonal work');
  });

  it('excludes remote jobs unless remote work is enabled', () => {
    const result = scoreJob({ ...job, workArrangement: 'remote' }, preferences);
    expect(result.excluded).toBe(true);
    expect(result.exclusionReason).toBe('Remote work is excluded by preferences');

    const included = scoreJob({ ...job, workArrangement: 'remote' }, { ...preferences, includeRemote: true });
    expect(included.excluded).toBe(false);
  });

  it('can reach the full 100-point score when every positive signal is supported', () => {
    const result = scoreJob({
      ...job,
      title: 'Entry Level Warehouse Associate',
      locationText: 'Minneapolis, MN',
      employmentRelationship: 'permanent',
      descriptionText: 'No experience required. High school diploma accepted. Pay range $18-$22 per hour.',
      postedAt: new Date().toISOString()
    }, preferences);
    expect(result.score).toBe(100);
    expect(result.breakdown.pay).toBe(10);
  });

  it('rewards confirmed hourly pay at or above the configured minimum', () => {
    const result = scoreJob({
      ...job,
      hourlyPayRange: { minCents: 2000, maxCents: 2400 }
    }, { ...preferences, minimumPayCents: 2000 });

    expect(result.excluded).toBe(false);
    expect(result.breakdown.pay).toBe(10);
    expect(result.reasons).toContain('Confirmed hourly pay meets your minimum');
  });

  it('excludes a confirmed hourly range entirely below the configured minimum', () => {
    const result = scoreJob({
      ...job,
      hourlyPayRange: { minCents: 1700, maxCents: 1999 }
    }, { ...preferences, minimumPayCents: 2000 });

    expect(result.excluded).toBe(true);
    expect(result.exclusionReason).toBe('Hourly pay is below your minimum');
    expect(result.breakdown.pay).toBe(0);
  });

  it('keeps pay ranges overlapping the minimum eligible with a neutral pay score', () => {
    const result = scoreJob({
      ...job,
      hourlyPayRange: { minCents: 1800, maxCents: 2200 }
    }, { ...preferences, minimumPayCents: 2000 });

    expect(result.excluded).toBe(false);
    expect(result.breakdown.pay).toBe(6);
    expect(result.reasons).not.toContain('Confirmed hourly pay meets your minimum');
  });

  it('keeps listings with unknown hourly pay eligible when a minimum is configured', () => {
    const result = scoreJob(job, { ...preferences, minimumPayCents: 2000 });

    expect(result.excluded).toBe(false);
    expect(result.breakdown.pay).toBe(6);
  });

  it('excludes a supported city beyond the configured search radius', () => {
    const result = scoreJob({ ...job, locationText: 'Duluth, MN' }, preferences);

    expect(result.excluded).toBe(true);
    expect(result.exclusionReason).toBe('Outside your search radius');
    expect(result.breakdown.location).toBe(0);
  });

  it('scores supported cities inside the radius and includes an approximate distance reason', () => {
    const result = scoreJob({ ...job, locationText: 'Eden Prairie, MN' }, preferences);

    expect(result.excluded).toBe(false);
    expect(result.breakdown.location).toBe(10);
    expect(result.reasons.some((reason) => reason.includes('straight-line'))).toBe(true);
  });

  it('excludes foreign and unresolved locations when a local search origin is configured', () => {
    for (const locationText of ['London', 'Dublin', 'Seattle, San Francisco', 'Des Moines, IA']) {
      const result = scoreJob({ ...job, locationText }, preferences);
      expect(result.excluded).toBe(true);
      expect(result.breakdown.location).toBe(0);
      expect(result.exclusionReason).toBe('Location could not be verified within your search radius');
    }
  });

  it('allows an explicitly remote listing only when remote work is enabled', () => {
    const excluded = scoreJob({ ...job, locationText: 'Remote', workArrangement: null }, preferences);
    expect(excluded.excluded).toBe(true);
    expect(excluded.exclusionReason).toBe('Remote work is excluded by preferences');

    const included = scoreJob({ ...job, locationText: 'Remote', workArrangement: null }, {
      ...preferences,
      includeRemote: true
    });
    expect(included.excluded).toBe(false);
  });

  it('ranks explicit target titles and confirmed resume skills above unrelated roles', () => {
    const preferencesWithTargets = { ...preferences, targetTitles: ['Customer Service Representative'], preferredKeywords: ['training provided'] };
    const aligned = scoreJob({ ...job, title: 'Customer Service Representative', descriptionText: 'Training provided. CRM and customer support.' }, preferencesWithTargets, ['CRM', 'customer support']);
    const unrelated = scoreJob({ ...job, title: 'Heavy Equipment Mechanic', descriptionText: 'Diesel engine repair.' }, preferencesWithTargets, ['CRM', 'customer support']);
    expect(aligned.score).toBeGreaterThan(unrelated.score);
    expect(aligned.reasons).toContain('Job title aligns with a target role');
    expect(aligned.reasons.some((reason) => reason.includes('Resume skills match'))).toBe(true);
  });

  it('enforces must-have and excluded keyword filters', () => {
    const required = scoreJob(job, { ...preferences, requiredKeywords: ['customer service'] });
    const excluded = scoreJob(job, { ...preferences, excludedKeywords: ['warehouse'] });
    expect(required.excluded).toBe(true);
    expect(required.exclusionReason).toContain('Missing required keywords');
    expect(excluded.excluded).toBe(true);
    expect(excluded.exclusionReason).toContain('Contains excluded keywords');
  });

  it('enforces a configured posting-age limit when a timestamp exists', () => {
    const old = scoreJob({ ...job, postedAt: '2020-01-01T00:00:00.000Z' }, { ...preferences, maxPostingAgeDays: 7 });
    expect(old.excluded).toBe(true);
    expect(old.exclusionReason).toBe('Posting is older than your selected limit');
  });

  it('does not reward a future posting date as fresh', () => {
    const result = scoreJob({ ...job, postedAt: '2999-01-01T00:00:00.000Z' }, preferences);
    expect(result.breakdown.freshness).toBe(3);
  });
});
