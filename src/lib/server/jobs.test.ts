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
});
