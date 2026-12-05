import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDatabase } from '#lib/server/db/index.js';
import { getProgressSnapshot } from '#lib/server/gamification.js';
import ProgressPage from './+page.svelte';
import type { PageData } from './$types.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-progress-component-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('progress page component rendering', () => {
  it('renders the progress dashboard, quests, career campaign, and achievement sections from its snapshot', () => {
    const progress = getProgressSnapshot();
    const data: PageData = {
      sessionIdleTimeoutMinutes: 30,
      browserNotificationsEnabled: false,
      plugins: [],
      authenticated: false,
      guest: false,
      onboardingComplete: false,
      localAiSetupPending: false,
      onboarding: null,
      progress
    };
    const { body, head } = render(ProgressPage, { props: { data } });

    expect(head).toContain('Progress &amp; achievements');
    expect(body).toContain('Progress &amp; achievements');
    expect(body).toContain('Daily quests');
    expect(body).toContain('Weekly quests');
    expect(body).toContain('LONG-TERM CAMPAIGN');
    expect(body).toContain('Achievements');
    expect(body).toContain('Save goals and reminders');
  });
});