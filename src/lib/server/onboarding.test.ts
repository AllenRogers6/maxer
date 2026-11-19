import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { POST as completeOnboarding } from '../../routes/api/onboarding/+server.js';
import { getDatabase } from './db/index.js';
import { getSearchPreferences } from './jobs.js';
import { isOnboardingComplete } from './onboarding.js';
import { getConfirmedResumeProfile } from './resumes.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, body?: unknown, ownerId: number | null = 1): never {
  const url = new URL(path, 'http://127.0.0.1:4173');
  return {
    locals: { ownerId },
    request: new Request(url, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    }),
    params: {},
    url
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-onboarding-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('first-run onboarding', () => {
  it('requires authentication and an explicit review before saving', async () => {
    expect(isOnboardingComplete()).toBe(false);
    const unauthorized = await completeOnboarding(event('POST', '/api/onboarding', {}, null));
    expect(unauthorized.status).toBe(401);

    const incomplete = await completeOnboarding(event('POST', '/api/onboarding', { reviewed: false }));
    expect(incomplete.status).toBe(400);
    expect(isOnboardingComplete()).toBe(false);
  });

  it('saves the confirmed profile and job-search preferences before marking setup complete', async () => {
    const result = await completeOnboarding(event('POST', '/api/onboarding', {
      reviewed: true,
      resumeId: null,
      profile: {
        fullName: 'Taylor Morgan',
        email: 'taylor@example.com',
        phone: '555-0100',
        location: 'Minneapolis, MN',
        summary: 'Early-career software developer.',
        skills: 'TypeScript\nSQL\nLinux',
        experience: 'Support technician · 2024–2026',
        education: 'Associate degree',
        certifications: '',
        city: 'Minneapolis',
        state: 'MN',
        postalCode: '55401',
        country: 'United States',
        linkedinUrl: '',
        portfolioUrl: '',
        githubUrl: '',
        otherLinks: '',
        projects: '',
        volunteerExperience: '',
        awards: '',
        languages: 'English',
        applicationSource: ''
      },
      preferences: {
        locationLabel: 'Minneapolis, MN',
        postalCode: '55401',
        radiusMiles: 25,
        employmentTypes: ['fulltime', 'internship'],
        includeRemote: true,
        preferredWorkArrangement: 'any',
        includeContract: false,
        minimumPayCents: 2500000,
        targetTitles: ['Junior Software Developer', 'IT Support Specialist'],
        requiredKeywords: ['TypeScript'],
        preferredKeywords: ['Linux', 'SQL'],
        excludedKeywords: ['commission only'],
        preferredIndustries: ['technology'],
        preferredShifts: ['day'],
        maxCommuteMinutes: 45
      }
    }));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ ok: true, completed: true });
    expect(isOnboardingComplete()).toBe(true);
    expect(getConfirmedResumeProfile()).toMatchObject({
      fullName: 'Taylor Morgan',
      email: 'taylor@example.com',
      skills: 'TypeScript, SQL, Linux'
    });
    expect(getSearchPreferences()).toMatchObject({
      locationLabel: 'Minneapolis, MN',
      postalCode: '55401',
      employmentTypes: ['fulltime', 'internship'],
      targetTitles: ['Junior Software Developer', 'IT Support Specialist'],
      requiredKeywords: ['TypeScript'],
      preferredIndustries: ['technology']
    });
  });
});
