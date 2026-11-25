import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { canonicalJobKey, scoreJob } from './jobs.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-jobs-test-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
}, 30000);

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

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
  it('keeps qualification fit conservative when required resume evidence is missing', () => {
    const result = scoreJob({
      ...job,
      descriptionText: 'Required Qualifications\n• 5+ years of warehouse operations experience.'
    }, preferences, {
      skills: [], certifications: [], education: '', experience: '', languages: ''
    });
    expect(result.excluded).toBe(false);
    expect(result.score).toBeLessThan(75);
    expect(result.breakdown.qualification).toBe(20);
    expect(result.breakdown.qualificationConfidence).toBe(0);
    expect(result.breakdown).not.toHaveProperty('entryLevel');
    expect(result.breakdown).not.toHaveProperty('education');
    expect(result.breakdown).not.toHaveProperty('resumeSkills');
    expect(result.breakdown).not.toHaveProperty('targetRole');
    expect(result.breakdown.confidence).toBeLessThan(100);
  });

  it('excludes explicitly unpaid work', () => {
    const result = scoreJob({ ...job, descriptionText: 'Unpaid volunteer position.' }, preferences);
    expect(result.excluded).toBe(true);
    expect(result.exclusionReason).toBe('Unpaid work');
  });

  it('does not exclude jobs when their employment relationship is unknown', () => {
    const result = scoreJob({ ...job, employmentType: null, employmentRelationship: null }, preferences);
    expect(result.excluded).toBe(false);
    expect(result.breakdown).not.toHaveProperty('stability');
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
      locationText: 'Remote',
      workArrangement: 'remote',
      employmentRelationship: 'permanent',
      descriptionText: 'No experience required. High school diploma accepted. Pay range $18-$22 per hour.',
      postedAt: new Date().toISOString()
    }, { ...preferences, includeRemote: true, preferredWorkArrangement: 'remote' }, {
      skills: [], certifications: [], education: 'High school diploma or GED',
      experience: '', languages: ''
    });
    expect(result.score).toBe(100);
    expect(result.breakdown).not.toHaveProperty('pay');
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
    expect(result.breakdown.pay).toBe(9);
    expect(result.reasons).not.toContain('Confirmed hourly pay meets your minimum');
  });

  it('keeps listings with unknown hourly pay eligible when a minimum is configured', () => {
    const result = scoreJob(job, { ...preferences, minimumPayCents: 2000 });

    expect(result.excluded).toBe(false);
    expect(result.breakdown).not.toHaveProperty('pay');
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
    expect(result.breakdown.location).toBeGreaterThan(0);
    expect(result.breakdown.location).toBeLessThan(10);
    expect(result.reasons.some((reason) => reason.includes('miles from your search location'))).toBe(true);
  });

  it('soft-scores foreign and unresolved locations when a local search origin is configured', () => {
    for (const locationText of ['London', 'Dublin', 'Seattle, San Francisco', 'Des Moines, IA']) {
      const result = scoreJob({ ...job, locationText }, preferences);
      expect(result.excluded).toBe(false);
      expect(result.breakdown.location).toBe(2);
      expect(result.reasons).toContain('Location could not be verified; match confidence is lower');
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
    const aligned = scoreJob({ ...job, title: 'Customer Support Agent', descriptionText: 'Training provided.\n\nRequired Qualifications\n• CRM\n• Customer support.' }, preferencesWithTargets, ['CRM', 'customer support']);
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
    expect(result.breakdown).not.toHaveProperty('freshness');
  });
  it('uses job-side skill coverage instead of dividing by the candidate skill list', () => {
    const descriptionText = 'Required Qualifications\n• Java\n• SQL\n• Kubernetes';
    const result = scoreJob({ ...job, descriptionText }, preferences,
      ['Java', 'SQL', 'Kubernetes', 'Python', 'Go', 'Rust', 'Docker', 'AWS', 'Excel', 'React']);
    expect(result.breakdown.resumeSkills).toBe(14);
    expect(result.reasons.some((reason) => reason.startsWith('Resume skills match:'))).toBe(true);
  });

  it('does not confuse Java with JavaScript, SQL with MySQL, or Go with good', () => {
    const java = scoreJob({ ...job, descriptionText: 'Required keyword: JavaScript.' },
      { ...preferences, requiredKeywords: ['java'] });
    const sql = scoreJob({ ...job, descriptionText: 'Required keyword: MySQL.' },
      { ...preferences, requiredKeywords: ['sql'] });
    const go = scoreJob({ ...job, descriptionText: 'Good communication skills required.' },
      { ...preferences, requiredKeywords: ['go'] });
    expect(java.excluded).toBe(true);
    expect(sql.excluded).toBe(true);
    expect(go.excluded).toBe(true);
  });

  it('does not exclude paid roles because benefits mention unpaid leave or temporary support', () => {
    const result = scoreJob({ ...job, descriptionText: 'Benefits\n• Paid and unpaid time off\n• Temporary housing support' }, preferences);
    expect(result.excluded).toBe(false);
    expect(result.exclusionReason).toBeNull();
  });

  it('does not report a temporary exclusion when contract work is allowed', () => {
    const result = scoreJob({ ...job, descriptionText: 'Temporary seasonal role.' },
      { ...preferences, includeContract: true });
    expect(result.excluded).toBe(false);
    expect(result.exclusionReason).toBeNull();
  });

  it('uses a three-mile nearby tier rather than excluding every job just outside the radius', async () => {
    const { distanceFromSearchOrigin } = await import('./geo.js');
    const distance = distanceFromSearchOrigin('Eden Prairie, MN', preferences.postalCode, preferences.locationLabel);
    expect(distance).not.toBeNull();
    const near = scoreJob({ ...job, locationText: 'Eden Prairie, MN' },
      { ...preferences, radiusMiles: Math.max(1, (distance ?? 5) - 1) });
    expect(near.excluded).toBe(false);
    expect(near.reasons).toContain('Slightly beyond your radius; shown as a nearby alternative');
  });

  it('compares annual USD pay to the configured hourly minimum', () => {
    const result = scoreJob({
      ...job,
      payMinCents: 5_200_000,
      payMaxCents: 6_240_000,
      payPeriod: 'year',
      currency: 'USD'
    }, { ...preferences, minimumPayCents: 2_000 });
    expect(result.breakdown.pay).toBe(10);
    expect(result.excluded).toBe(false);
  });

  it('penalizes stale postings and excludes closed postings', () => {
    const postedAt = new Date(Date.now() - 10 * 86400000).toISOString();
    const active = scoreJob({ ...job, postedAt, status: 'active' }, preferences);
    const stale = scoreJob({ ...job, postedAt, status: 'stale' }, preferences);
    const closed = scoreJob({ ...job, postedAt, status: 'closed' }, preferences);
    expect(stale.score).toBeLessThan(active.score);
    expect(closed.excluded).toBe(true);
    expect(closed.exclusionReason).toBe('Listing is closed');
  });

  it('matches synonym job titles and scores experience gaps progressively', () => {
    const title = scoreJob({ ...job, title: 'Customer Support Agent' },
      { ...preferences, targetTitles: ['Customer Service Representative'] });
    const experience = scoreJob({
      ...job,
      descriptionText: 'Required Qualifications\n• 5+ years of experience',
      postedAt: null
    }, preferences, {
      skills: [], certifications: [], education: '',
      experience: '4 years of professional experience', languages: ''
    });
    expect(title.breakdown.targetRole).toBe(14);
    expect(experience.reasons.some((reason) => reason.includes('Required qualifications not found'))).toBe(true);
    expect(experience.reasons.some((reason) => reason.includes('Experience gap'))).toBe(false);
  });

  it('keeps the exclusion reason tied to an active exclusion condition', () => {
    const result = scoreJob({
      ...job,
      descriptionText: 'This is a temporary seasonal role.',
      locationText: 'London'
    }, { ...preferences, includeContract: true });
    expect(result.excluded).toBe(false);
    expect(result.exclusionReason).toBeNull();
  });

  it('scores remote, hybrid, and on-site work against the preferred arrangement', () => {
    const remote = scoreJob({ ...job, workArrangement: 'remote', locationText: 'Remote' },
      { ...preferences, includeRemote: true, preferredWorkArrangement: 'remote' });
    const remoteAgainstOnsite = scoreJob({ ...job, workArrangement: 'remote', locationText: 'Remote' },
      { ...preferences, includeRemote: true, preferredWorkArrangement: 'onsite' });
    const hybrid = scoreJob({ ...job, workArrangement: 'hybrid', locationText: null },
      { ...preferences, preferredWorkArrangement: 'hybrid' });
    expect(remote.breakdown.location).toBe(10);
    expect(remoteAgainstOnsite.breakdown.location).toBe(2);
    expect(hybrid.breakdown.location).toBe(9.5);
  });

});
