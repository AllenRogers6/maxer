import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { getSearchPreferences, updateSearchPreferences } from './jobs.js';
import {
  applyWorkspacePersonalizationProfile,
  createWorkspacePersonalizationProfile,
  deleteWorkspacePersonalizationProfile,
  importWorkspaceProfileSyncItems,
  listWorkspacePersonalizationProfiles,
  listWorkspaceProfileSyncItems,
  updateWorkspacePersonalizationProfile,
  WorkspacePersonalizationError
} from './workspace-personalization.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-workspace-personalization-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  const client = getDatabase().sqlite;
  client.prepare('DELETE FROM workspace_personalization_profiles').run();
  client.prepare('DELETE FROM workspace_sync_imports').run();
  client.prepare('DELETE FROM preferences').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('workspace personalization profiles', () => {
  it('captures current search and recommendation settings and applies a saved profile', () => {
    const current = getSearchPreferences();
    updateSearchPreferences({
      ...current,
      locationLabel: 'Minneapolis, MN',
      targetTitles: ['Support Specialist', 'Help Desk Technician'],
      preferredKeywords: ['customer service', 'troubleshooting'],
      recommendationFocus: 'relevance'
    });

    const created = createWorkspacePersonalizationProfile({
      name: 'Local support roles',
      description: 'A focused search for local support positions.'
    });
    expect(created).toMatchObject({ name: 'Local support roles' });
    expect(listWorkspacePersonalizationProfiles()).toContainEqual(created);
    expect(listWorkspaceProfileSyncItems()[0]).toMatchObject({
      id: created.id,
      preferences: {
        locationLabel: 'Minneapolis, MN',
        targetTitles: ['Support Specialist', 'Help Desk Technician'],
        preferredKeywords: ['customer service', 'troubleshooting'],
        recommendationFocus: 'relevance'
      }
    });

    updateSearchPreferences({
      ...getSearchPreferences(),
      locationLabel: 'Remote, United States',
      targetTitles: ['Software Developer'],
      preferredKeywords: ['TypeScript']
    });
    applyWorkspacePersonalizationProfile(created.id);
    expect(getSearchPreferences()).toMatchObject({
      locationLabel: 'Minneapolis, MN',
      targetTitles: ['Support Specialist', 'Help Desk Technician'],
      preferredKeywords: ['customer service', 'troubleshooting'],
      recommendationFocus: 'relevance'
    });
  });

  it('preserves empty and legacy search preference values in saved profiles', () => {
    updateSearchPreferences({
      ...getSearchPreferences(),
      locationLabel: '',
      employmentTypes: [],
      targetTitles: Array.from({ length: 20 }, (_, index) => 'Legacy target ' + index),
      preferredIndustries: ['legacy-industry'],
      preferredShifts: ['rotating-shift']
    });
    const created = createWorkspacePersonalizationProfile({ name: 'Legacy-compatible profile' });
    const saved = listWorkspaceProfileSyncItems().find((item) => item.id === created.id);
    expect(saved?.preferences).toMatchObject({
      locationLabel: '',
      employmentTypes: [],
      targetTitles: Array.from({ length: 20 }, (_, index) => 'Legacy target ' + index),
      preferredIndustries: ['legacy-industry'],
      preferredShifts: ['rotating-shift']
    });
  });

  it('updates and deletes profiles without changing current settings', () => {
    const created = createWorkspacePersonalizationProfile({ name: 'Initial profile' });
    updateSearchPreferences({
      ...getSearchPreferences(),
      locationLabel: 'St. Paul, MN',
      targetTitles: ['Administrative Assistant']
    });
    const updated = updateWorkspacePersonalizationProfile(created.id, {
      name: 'Administrative roles',
      description: 'A second strategy.'
    });
    expect(updated).toMatchObject({ id: created.id, name: 'Administrative roles', description: 'A second strategy.' });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(1);
    expect(deleteWorkspacePersonalizationProfile(created.id)).toBe(true);
    expect(deleteWorkspacePersonalizationProfile(created.id)).toBe(false);
    expect(getSearchPreferences()).toMatchObject({
      locationLabel: 'St. Paul, MN',
      targetTitles: ['Administrative Assistant']
    });
  });

  it('rejects duplicate names, invalid input, and profiles beyond the workspace limit', () => {
    createWorkspacePersonalizationProfile({ name: 'Evening shift' });
    expect(() => createWorkspacePersonalizationProfile({ name: 'evening SHIFT' }))
      .toThrow(WorkspacePersonalizationError);
    expect(() => createWorkspacePersonalizationProfile({ name: '   ' }))
      .toThrow(/profile name/i);
    expect(() => createWorkspacePersonalizationProfile({ name: 'x'.repeat(81) }))
      .toThrow(/1 to 80/i);

    for (let index = 1; index < 30; index += 1) {
      createWorkspacePersonalizationProfile({ name: 'Profile ' + index });
    }
    expect(() => createWorkspacePersonalizationProfile({ name: 'One too many' }))
      .toThrow(/up to 30/i);
  });

  it('imports profiles idempotently and resolves name and identifier collisions', () => {
    const source = createWorkspacePersonalizationProfile({ name: 'Transfer profile' });
    const item = listWorkspaceProfileSyncItems()[0];
    if (!item) throw new Error('Expected a profile sync item.');
    const bundleId = '00000000-0000-4000-8000-000000000001';
    const fingerprint = 'a'.repeat(64);

    const first = importWorkspaceProfileSyncItems(bundleId, fingerprint, [item]);
    expect(first).toEqual({ imported: 1, alreadyImported: false });
    const profiles = listWorkspaceProfileSyncItems();
    expect(profiles).toHaveLength(2);
    expect(profiles.map((profile) => profile.name)).toContain('Transfer profile (Imported)');
    expect(new Set(profiles.map((profile) => profile.id)).size).toBe(2);

    expect(importWorkspaceProfileSyncItems(bundleId, fingerprint, [item]))
      .toEqual({ imported: 0, alreadyImported: true });
    expect(() => importWorkspaceProfileSyncItems(bundleId, 'b'.repeat(64), [item]))
      .toThrow(/different contents/i);
    expect(listWorkspaceProfileSyncItems()).toHaveLength(2);
    expect(source.id).toBe(profiles[0]?.id);
  });
});
