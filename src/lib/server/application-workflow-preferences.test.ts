import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  getApplicationWorkflowPreferences,
  getDefaultApplicationFollowUpAt,
  rememberApplicationResumeChoice,
  saveApplicationWorkflowPreferences
} from './application-workflow-preferences.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-workflow-preferences-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const database = getDatabase().sqlite;
  const now = new Date().toISOString();
  database.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application workflow preferences', () => {
  it('returns safe defaults for an unconfigured workspace', () => {
    expect(getApplicationWorkflowPreferences()).toMatchObject({
      lastResumeChoice: null,
      lastTemplate: 'ats',
      queueMaxConcurrency: 1,
      queueDailyQuota: 3,
      followUpDays: 7
    });
  });

  it('persists supported template and resume choices and clamps queue limits', () => {
    const resumeId = '00000000-0000-4000-8000-000000000001';
    const saved = saveApplicationWorkflowPreferences({
      lastResumeChoice: resumeId,
      lastTemplate: 'executive',
      queueMaxConcurrency: 99,
      queueDailyQuota: 0,
      followUpDays: 45
    });
    expect(saved).toMatchObject({
      lastResumeChoice: resumeId,
      lastTemplate: 'executive',
      queueMaxConcurrency: 2,
      queueDailyQuota: 1,
      followUpDays: 30
    });
  });

  it('rejects unsupported templates and oversized resume choices', () => {
    expect(() => saveApplicationWorkflowPreferences({
      lastTemplate: 'unsupported' as never
    })).toThrow('Choose a supported resume template.');
    expect(() => saveApplicationWorkflowPreferences({
      lastResumeChoice: 'x'.repeat(81)
    })).toThrow('The saved resume choice is invalid.');
  });

  it('ignores malformed remembered resume IDs and persists valid UUIDs', () => {
    const validId = '00000000-0000-4000-8000-000000000002';
    saveApplicationWorkflowPreferences({ lastResumeChoice: null });
    rememberApplicationResumeChoice('not-a-resume-id');
    expect(getApplicationWorkflowPreferences().lastResumeChoice).toBeNull();

    rememberApplicationResumeChoice(validId);
    expect(getApplicationWorkflowPreferences().lastResumeChoice).toBe(validId);
  });

  it('sets the follow-up to 9 AM after the configured number of local calendar days', () => {
    saveApplicationWorkflowPreferences({ followUpDays: 4 });
    const from = new Date(2026, 0, 1, 13, 37, 0, 0);
    const expected = new Date(from);
    expected.setDate(expected.getDate() + 4);
    expected.setHours(9, 0, 0, 0);
    expect(getDefaultApplicationFollowUpAt(from)).toBe(expected.toISOString());
  });
});
