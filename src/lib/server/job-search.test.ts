import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob, searchJobs, type JobSearchFilters } from './jobs.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
let firstJobId = '';
let secondJobId = '';

const filters = (overrides: Partial<JobSearchFilters> = {}): JobSearchFilters => ({
  query: '',
  location: '',
  employmentType: '',
  workArrangement: '',
  sourceId: '',
  postedWithinDays: null,
  sort: 'relevance',
  page: 1,
  pageSize: 20,
  ...overrides
});

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-job-search-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const client = getDatabase().sqlite;

  firstJobId = addManualJob({
    title: 'Customer Support Specialist',
    employerName: 'Aster Services',
    locationText: 'Minneapolis, MN',
    url: 'https://example.com/aster',
    descriptionText: 'Customer support and account assistance.'
  }).id;
  secondJobId = addManualJob({
    title: 'Warehouse Associate',
    employerName: 'Beacon Logistics',
    locationText: 'Bloomington, MN',
    url: 'https://example.com/beacon',
    descriptionText: 'Full-time warehouse operations.'
  }).id;

  client.prepare("UPDATE job_postings SET employment_type = 'fulltime', work_arrangement = 'onsite', posted_at = ? WHERE id = ?")
    .run(new Date().toISOString(), firstJobId);
  client.prepare("UPDATE job_postings SET employment_type = 'parttime', work_arrangement = 'hybrid', posted_at = ? WHERE id = ?")
    .run(new Date().toISOString(), secondJobId);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('unified job search', () => {
  it('combines keyword, location, employment type, and work-arrangement filters', () => {
    const result = searchJobs(filters({
      query: 'customer support',
      location: 'Minneapolis',
      employmentType: 'fulltime',
      workArrangement: 'onsite'
    }));

    expect(result.total).toBe(1);
    expect(result.jobs.map((job) => job.id)).toEqual([firstJobId]);
  });

  it('sorts consistently and paginates without repeating results', () => {
    const firstPage = searchJobs(filters({ sort: 'company', page: 1, pageSize: 1 }));
    const secondPage = searchJobs(filters({ sort: 'company', page: 2, pageSize: 1 }));

    expect(firstPage.total).toBe(2);
    expect(firstPage.pageCount).toBe(2);
    expect(firstPage.jobs.map((job) => job.id)).toEqual([firstJobId]);
    expect(secondPage.jobs.map((job) => job.id)).toEqual([secondJobId]);
  });

  it('clamps invalid page sizes and pages to supported bounds', () => {
    const result = searchJobs(filters({ page: 999, pageSize: 999 }));
    expect(result.pageSize).toBe(20);
    expect(result.page).toBe(1);
    expect(result.pageCount).toBe(1);
  });
});
