import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob, createApplication, listApplications, listHiddenJobs, listJobs, updateApplication, updateDisposition } from './jobs.js';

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
