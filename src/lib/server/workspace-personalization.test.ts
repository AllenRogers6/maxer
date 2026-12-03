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
  getWorkspaceProfileSyncSnapshot,
  listWorkspacePersonalizationProfiles,
  listWorkspaceProfileSyncDeletions,
  listWorkspaceProfileSyncItems,
  updateWorkspacePersonalizationProfile,
  updateWorkspacePersonalizationProfileDetails,
  WorkspacePersonalizationError,
  type WorkspaceProfileSyncItem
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
  client.prepare('DELETE FROM workspace_sync_profile_deletions').run();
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
      recommendationFocus: 'relevance',
      marketDataRefreshHours: 168,
      marketDataProvider: 'world-bank',
      marketDataScope: 'country',
      marketDataCountryCode: 'CAN'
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
        recommendationFocus: 'relevance',
        marketDataRefreshHours: 168,
        marketDataProvider: 'world-bank',
        marketDataScope: 'country',
        marketDataCountryCode: 'CAN'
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
      recommendationFocus: 'relevance',
      marketDataRefreshHours: 168,
      marketDataProvider: 'world-bank',
      marketDataScope: 'country',
      marketDataCountryCode: 'CAN'
    });
    expect(listWorkspaceProfileSyncItems()[0]?.preferences).not.toHaveProperty('browserHeadless');
    expect(listWorkspaceProfileSyncItems()[0]?.preferences).not.toHaveProperty('autoTailorApplications');
    expect(listWorkspaceProfileSyncItems()[0]?.preferences).not.toHaveProperty('sessionIdleTimeoutMinutes');
  });

  it('preserves a user configuration with every match signal disabled', () => {
    const currentPreferences = getSearchPreferences();
    const matchScoringSignals = currentPreferences.matchScoringSignals ?? [];
    expect(matchScoringSignals.length).toBeGreaterThan(0);
    updateSearchPreferences({
      ...currentPreferences,
      matchScoringSignals: matchScoringSignals.map((signal) => ({
        ...signal,
        enabled: false,
        weight: 0
      }))
    });
    const created = createWorkspacePersonalizationProfile({ name: 'Manual-only matching' });
    const profile = listWorkspaceProfileSyncItems().find((item) => item.id === created.id);
    expect(profile?.preferences.matchScoringSignals.every((signal) => !signal.enabled && signal.weight === 0)).toBe(true);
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
    expect(listWorkspaceProfileSyncDeletions()).toHaveLength(1);
    expect(listWorkspaceProfileSyncDeletions()[0]).toMatchObject({ id: created.id });
    expect(Date.parse(listWorkspaceProfileSyncDeletions()[0]?.deletedAt ?? '')).toBeGreaterThan(Date.parse(updated?.updatedAt ?? ''));
    expect(getSearchPreferences()).toMatchObject({
      locationLabel: 'St. Paul, MN',
      targetTitles: ['Administrative Assistant']
    });
  });

  it('rolls back all search preferences when the remote-region write fails', () => {
    updateSearchPreferences({
      ...getSearchPreferences(),
      locationLabel: 'Before atomic update',
      remoteRegionPreference: 'any',
      includeGovernmentJobs: true
    });
    const client = getDatabase().sqlite;
    client.exec(`
      CREATE TRIGGER reject_remote_region_preference
      BEFORE UPDATE OF remote_region_preference ON preferences
      WHEN NEW.remote_region_preference = 'us-only'
      BEGIN
        SELECT RAISE(ABORT, 'simulated preference write failure');
      END;
    `);
    try {
      expect(() => updateSearchPreferences({
        ...getSearchPreferences(),
        locationLabel: 'Must roll back',
        remoteRegionPreference: 'us-only',
        includeGovernmentJobs: false
      })).toThrow(/simulated preference write failure/i);
    } finally {
      client.exec('DROP TRIGGER IF EXISTS reject_remote_region_preference');
    }
    expect(getSearchPreferences()).toMatchObject({
      locationLabel: 'Before atomic update',
      remoteRegionPreference: 'any',
      includeGovernmentJobs: true
    });
  });

  it('supports deletion histories beyond the former 10,000-record ceiling', () => {
    const deletions = Array.from({ length: 10_001 }, (_, index) => ({
      id: '00000000-0000-4000-8000-' + index.toString(16).padStart(12, '0'),
      deletedAt: new Date(Date.UTC(2026, 0, 1) + index).toISOString()
    }));
    const imported = importWorkspaceProfileSyncItems(
      '00000000-0000-4000-8000-000000000010',
      'a'.repeat(64),
      [],
      deletions
    );
    expect(imported).toMatchObject({ deleted: 0, ignored: 10_001, alreadyImported: false });
    expect(listWorkspaceProfileSyncDeletions()).toHaveLength(10_001);
    expect(getWorkspaceProfileSyncSnapshot().deletions).toHaveLength(10_001);
  });

  it('renames profile metadata without replacing its saved preference snapshot', () => {
    updateSearchPreferences({
      ...getSearchPreferences(),
      locationLabel: 'Minneapolis, MN',
      targetTitles: ['Customer Support Specialist']
    });
    const created = createWorkspacePersonalizationProfile({ name: 'Original name' });
    const before = listWorkspaceProfileSyncItems().find((item) => item.id === created.id);
    if (!before) throw new Error('Expected a saved profile.');
    updateSearchPreferences({
      ...getSearchPreferences(),
      locationLabel: 'Remote, United States',
      targetTitles: ['Software Developer']
    });
    const renamed = updateWorkspacePersonalizationProfileDetails(created.id, {
      name: 'Renamed profile',
      description: 'Metadata-only change.'
    });
    expect(renamed).toMatchObject({ id: created.id, name: 'Renamed profile', description: 'Metadata-only change.' });
    expect(Date.parse(renamed?.updatedAt ?? '')).toBeGreaterThan(Date.parse(before.updatedAt));
    expect(listWorkspaceProfileSyncItems().find((item) => item.id === created.id)?.preferences).toEqual(before.preferences);
    expect(listWorkspaceProfileSyncItems().find((item) => item.id === created.id)?.updatedAt).toBe(renamed?.updatedAt);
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

  it('merges newer profile revisions by stable ID without duplicating or renaming the profile', () => {
    const created = createWorkspacePersonalizationProfile({ name: 'Transfer profile' });
    const original = listWorkspaceProfileSyncItems().find((item) => item.id === created.id);
    if (!original) throw new Error('Expected a profile sync item.');

    getDatabase().sqlite.prepare('DELETE FROM workspace_personalization_profiles WHERE id = ?').run(created.id);
    const first = importWorkspaceProfileSyncItems(
      '00000000-0000-4000-8000-000000000001',
      'a'.repeat(64),
      [original]
    );
    expect(first).toEqual({ created: 1, updated: 0, deleted: 0, ignored: 0, alreadyImported: false });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(1);
    expect(listWorkspacePersonalizationProfiles()[0]).toMatchObject({ id: created.id, name: 'Transfer profile' });

    const newer: WorkspaceProfileSyncItem = {
      ...original,
      name: 'Transfer profile',
      description: 'Newer description from another device.',
      createdAt: original.createdAt,
      updatedAt: new Date(Date.parse(original.updatedAt) + 60_000).toISOString(),
      preferences: {
        ...original.preferences,
        locationLabel: 'St. Paul, MN'
      }
    };
    const second = importWorkspaceProfileSyncItems(
      '00000000-0000-4000-8000-000000000002',
      'b'.repeat(64),
      [newer]
    );
    expect(second).toEqual({ created: 0, updated: 1, deleted: 0, ignored: 0, alreadyImported: false });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(1);
    expect(listWorkspacePersonalizationProfiles()[0]).toMatchObject({ id: created.id, name: 'Transfer profile' });
    expect(listWorkspaceProfileSyncItems()[0]?.preferences.locationLabel).toBe('St. Paul, MN');

    const stale = importWorkspaceProfileSyncItems(
      '00000000-0000-4000-8000-000000000003',
      'c'.repeat(64),
      [original]
    );
    expect(stale).toMatchObject({ created: 0, updated: 0, deleted: 0, ignored: 1, alreadyImported: false });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(1);
  });

  it('resolves same-timestamp concurrent edits consistently regardless of import order', () => {
    const created = createWorkspacePersonalizationProfile({ name: 'Concurrent revision' });
    const original = listWorkspaceProfileSyncItems().find((item) => item.id === created.id);
    if (!original) throw new Error('Expected a profile sync item.');
    const sharedTimestamp = new Date(Date.parse(original.updatedAt) + 60_000).toISOString();
    const revisionA: WorkspaceProfileSyncItem = {
      ...original,
      description: 'Revision from device A.',
      updatedAt: sharedTimestamp
    };
    const revisionB: WorkspaceProfileSyncItem = {
      ...original,
      description: 'Revision from device B.',
      updatedAt: sharedTimestamp,
      preferences: {
        ...original.preferences,
        locationLabel: 'Remote, United States'
      }
    };

    const importRevision = (item: WorkspaceProfileSyncItem, bundleId: string, fingerprint: string) =>
      importWorkspaceProfileSyncItems(bundleId, fingerprint, [item]);

    getDatabase().sqlite.prepare('DELETE FROM workspace_personalization_profiles').run();
    importRevision(revisionA, '00000000-0000-4000-8000-000000000011', '1'.repeat(64));
    importRevision(revisionB, '00000000-0000-4000-8000-000000000012', '2'.repeat(64));
    const firstOrderWinner = listWorkspacePersonalizationProfiles()[0]?.description;

    getDatabase().sqlite.prepare('DELETE FROM workspace_personalization_profiles').run();
    getDatabase().sqlite.prepare('DELETE FROM workspace_sync_imports').run();
    importRevision(revisionB, '00000000-0000-4000-8000-000000000013', '3'.repeat(64));
    importRevision(revisionA, '00000000-0000-4000-8000-000000000014', '4'.repeat(64));
    const reverseOrderWinner = listWorkspacePersonalizationProfiles()[0]?.description;

    expect(firstOrderWinner).toBe(reverseOrderWinner);
  });

  it('propagates deletion tombstones and prevents a stale profile from being resurrected', () => {
    const created = createWorkspacePersonalizationProfile({ name: 'Delete across devices' });
    const original = listWorkspaceProfileSyncItems().find((item) => item.id === created.id);
    if (!original) throw new Error('Expected a profile sync item.');
    const deletion = {
      id: created.id,
      deletedAt: new Date(Date.parse(original.updatedAt) + 60_000).toISOString()
    };
    const removed = importWorkspaceProfileSyncItems(
      '00000000-0000-4000-8000-000000000004',
      'd'.repeat(64),
      [],
      [deletion]
    );
    expect(removed).toEqual({ created: 0, updated: 0, deleted: 1, ignored: 0, alreadyImported: false });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(0);
    expect(listWorkspaceProfileSyncDeletions()).toContainEqual(deletion);

    const stale = importWorkspaceProfileSyncItems(
      '00000000-0000-4000-8000-000000000005',
      'e'.repeat(64),
      [original]
    );
    expect(stale).toMatchObject({ created: 0, updated: 0, deleted: 0, ignored: 1, alreadyImported: false });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(0);
    expect(listWorkspaceProfileSyncDeletions()).toContainEqual(deletion);
  });

  it('rejects a reused bundle identity with different contents', () => {
    const profile = createWorkspacePersonalizationProfile({ name: 'Receipt validation' });
    const item = listWorkspaceProfileSyncItems().find((entry) => entry.id === profile.id);
    if (!item) throw new Error('Expected a profile sync item.');
    const bundleId = '00000000-0000-4000-8000-000000000006';
    expect(importWorkspaceProfileSyncItems(bundleId, 'f'.repeat(64), [item]).alreadyImported).toBe(false);
    expect(() => importWorkspaceProfileSyncItems(bundleId, '0'.repeat(64), [item]))
      .toThrow(/different contents/i);
  });
});
