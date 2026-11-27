import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addManualJob, createApplication } from './jobs.js';
import { getDatabase } from './db/index.js';
import { captureAppliedResumeVariant } from './application-outcome-snapshot.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-outcome-snapshot-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('applied resume outcome snapshots', () => {
  it('records the unselected-resume state when an application is marked as applied', () => {
    const job = addManualJob({
      title: 'Snapshot test role',
      employerName: 'Snapshot test employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.test/snapshot-role'
    });
    const application = createApplication(job.id);

    captureAppliedResumeVariant(application.id);

    const result = getDatabase().sqlite.prepare(
      'SELECT applied_resume_variant, applied_tailoring_enabled FROM applications WHERE id = ?'
    ).get(application.id) as { applied_resume_variant: string | null; applied_tailoring_enabled: number | null };

    expect(result).toEqual({
      applied_resume_variant: 'No resume recorded',
      applied_tailoring_enabled: 0
    });
  });

  it('preserves an existing applied snapshot when later selected-resume state changes', () => {
    const job = addManualJob({
      title: 'Preserved snapshot role',
      employerName: 'Snapshot employer',
      locationText: 'Bloomington, MN',
      url: 'https://jobs.example.test/preserved-snapshot'
    });
    const application = createApplication(job.id);
    getDatabase().sqlite.prepare(
      "UPDATE applications SET applied_resume_variant = 'Candidate-approved PDF', applied_tailoring_enabled = 1 WHERE id = ?"
    ).run(application.id);

    captureAppliedResumeVariant(application.id);

    const result = getDatabase().sqlite.prepare(
      'SELECT applied_resume_variant, applied_tailoring_enabled FROM applications WHERE id = ?'
    ).get(application.id);

    expect(result).toEqual({
      applied_resume_variant: 'Candidate-approved PDF',
      applied_tailoring_enabled: 1
    });
  });
});
