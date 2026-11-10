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
  employmentTypes: ['fulltime', 'parttime'],
  includeRemote: false,
  includeContract: false,
  minimumPayCents: null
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
    expect(result.breakdown.stability).toBe(12);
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

  it('does not reward a future posting date as fresh', () => {
    const result = scoreJob({ ...job, postedAt: '2999-01-01T00:00:00.000Z' }, preferences);
    expect(result.breakdown.freshness).toBe(6);
  });
});
