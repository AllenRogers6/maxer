import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob, addSource, createApplication, listApplications, listHiddenJobs, listJobs, runSearch, updateApplication, updateDisposition } from './jobs.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-jobs-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

afterEach(() => vi.unstubAllGlobals());

describe('persisted job dispositions', () => {
  it('allows dismissed jobs to be reviewed and restored to visible results', () => {
    const job = addManualJob({
      title: 'Warehouse Associate',
      employerName: 'Example Logistics',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/warehouse-associate'
    });

    expect(updateDisposition(job.id, 'hidden')).toBe(true);
    expect(listJobs().some((item) => item.id === job.id)).toBe(false);
    expect(listHiddenJobs().some((item) => item.id === job.id)).toBe(true);

    expect(updateDisposition(job.id, 'seen')).toBe(true);
    expect(listHiddenJobs().some((item) => item.id === job.id)).toBe(false);
    expect(listJobs().some((item) => item.id === job.id)).toBe(true);
  });
  it('persists follow-up dates and private notes for tracked applications', () => {
    const job = addManualJob({
      title: 'Customer Support Associate',
      employerName: 'Example Services',
      locationText: 'Minneapolis, MN',
      url: 'https://example.com/jobs/customer-support-associate'
    });
    const application = createApplication(job.id);
    const followUpAt = '2026-11-12T15:00:00.000Z';

    expect(updateApplication(application.id, {
      followUpAt,
      notes: 'Recruiter requested a follow-up call.'
    })).toBe(true);

    const stored = listApplications().find((item) => item.id === application.id);
    expect(stored).toMatchObject({
      followUpAt,
      notes: 'Recruiter requested a follow-up call.'
    });
    expect(stored?.history).toHaveLength(1);
  });

});

describe('persisted source compensation', () => {
  it('stores and refreshes explicit hourly pay ranges from Greenhouse listings', async () => {
    addSource({
      kind: 'greenhouse',
      displayName: 'Pay Persistence Employer',
      identifier: 'pay-persistence-employer'
    });

    const response = (minimum: string, maximum: string) => new Response(JSON.stringify({
      jobs: [{
        id: 901,
        title: 'Customer Service Representative',
        location: { name: 'Minneapolis, MN' },
        metadata: [{ name: 'Salary Range', value: `$${minimum}-$${maximum} per hour` }]
      }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(response('18.50', '22.75'))
      .mockResolvedValueOnce(response('19.50', '23.50')));

    const firstRun = await runSearch();
    expect(firstRun).toMatchObject({ status: 'completed', resultCount: 1, errorCount: 0 });

    const readPay = () => getDatabase().sqlite.prepare(
      'SELECT pay_min_cents AS payMinCents, pay_max_cents AS payMaxCents, pay_period AS payPeriod, currency FROM job_postings WHERE title = ?'
    ).get('Customer Service Representative') as {
      payMinCents: number | null;
      payMaxCents: number | null;
      payPeriod: string | null;
      currency: string | null;
    } | undefined;

    expect(readPay()).toEqual({
      payMinCents: 1850,
      payMaxCents: 2275,
      payPeriod: 'hour',
      currency: 'USD'
    });
    expect(listJobs().find((job) => job.title === 'Customer Service Representative')).toMatchObject({
      payMinCents: 1850,
      payMaxCents: 2275,
      payPeriod: 'hour',
      currency: 'USD'
    });

    const secondRun = await runSearch();
    expect(secondRun).toMatchObject({ status: 'completed', resultCount: 1, errorCount: 0 });
    expect(readPay()).toEqual({
      payMinCents: 1950,
      payMaxCents: 2350,
      payPeriod: 'hour',
      currency: 'USD'
    });
    expect(listJobs().find((job) => job.title === 'Customer Service Representative')).toMatchObject({
      payMinCents: 1950,
      payMaxCents: 2350,
      payPeriod: 'hour',
      currency: 'USD'
    });
  });
});
