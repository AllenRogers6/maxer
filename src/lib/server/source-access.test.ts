import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addSource } from './jobs.js';
import { SOURCE_ADAPTERS, listSourceAdapters } from './source-adapters.js';
import {
  assertSourceCapabilities,
  getSourceAccessPolicy,
  isSourceCapabilityAllowed,
  saveSourceAccessPolicy
} from './source-access.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-source-access-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('shared source adapter registry', () => {
  it('provides one typed adapter contract for every configured feed kind', () => {
    expect(listSourceAdapters().map((adapter) => adapter.kind).sort()).toEqual([
      'adzuna', 'greenhouse', 'jobicy', 'lever', 'public_page', 'remoteok', 'usajobs'
    ]);
    for (const adapter of listSourceAdapters()) {
      expect(adapter.endpointHost).toBeTruthy();
      expect(adapter.documentationUrl).toMatch(/^https:\/\//);
      expect(adapter.capabilities).toContain('jobs.discover');
      expect(SOURCE_ADAPTERS[adapter.kind]).toBe(adapter);
    }
  });
});

describe('source access policy registry', () => {
  it('defaults to unreviewed and denies every adapter capability', () => {
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Unreviewed Policy Employer',
      identifier: 'unreviewed-policy-employer'
    });
    const policy = getSourceAccessPolicy(source.id);
    expect(policy?.status).toBe('unreviewed');
    expect(policy?.accessType).toBe('employer_ats');
    expect(policy?.host).toBe('boards-api.greenhouse.io');
    expect(policy?.capabilities.every((item) => !item.allowed)).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
    expect(() => assertSourceCapabilities(source.id, ['jobs.discover'])).toThrow(/not approved/i);
  });

  it('requires evidence for each granted operation and persists individual permissions', () => {
    const source = addSource({
      kind: 'lever',
      displayName: 'Reviewed Policy Employer',
      identifier: 'reviewed-policy-employer'
    });
    const initial = getSourceAccessPolicy(source.id);
    expect(initial).not.toBeNull();
    const capabilities = initial!.capabilities.map((item) => ({
      capability: item.capability,
      allowed: true,
      permissionBasis: 'written_authorization' as const,
      evidenceUrl: 'https://permissions.example.test/lever'
    }));

    expect(() => saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl: null,
      termsUrl: null,
      attributionText: null,
      retentionDays: null,
      requestsPerMinute: 10,
      maxPages: 1,
      reviewNotes: null,
      capabilities
    })).toThrow(/documentation or terms evidence/i);

    const saved = saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl: 'https://permissions.example.test/lever',
      termsUrl: 'https://permissions.example.test/terms',
      attributionText: 'Listing attribution required.',
      retentionDays: 90,
      requestsPerMinute: 8,
      maxPages: 1,
      reviewNotes: 'Reviewed test fixture.',
      capabilities
    });
    expect(saved.status).toBe('approved');
    expect(saved.reviewedAt).toBeTruthy();
    expect(saved.capabilities.every((item) => item.allowed && item.permissionBasis === 'written_authorization')).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);
    expect(() => assertSourceCapabilities(source.id, ['jobs.discover', 'jobs.store', 'jobs.display'])).not.toThrow();

    const revoked = saveSourceAccessPolicy(source.id, {
      status: 'revoked',
      evidenceUrl: saved.evidenceUrl,
      termsUrl: saved.termsUrl,
      attributionText: saved.attributionText,
      retentionDays: saved.retentionDays,
      requestsPerMinute: saved.requestsPerMinute,
      maxPages: saved.maxPages,
      reviewNotes: 'Permission withdrawn.',
      capabilities: saved.capabilities
    });
    expect(revoked.status).toBe('revoked');
    expect(revoked.capabilities.every((item) => !item.allowed)).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
  });

  it('does not permit grants outside an adapter declared capability set', () => {
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Capability Boundary Employer',
      identifier: 'capability-boundary-employer'
    });
    const initial = getSourceAccessPolicy(source.id)!;
    expect(() => saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl: 'https://permissions.example.test/greenhouse',
      termsUrl: null,
      attributionText: null,
      retentionDays: null,
      requestsPerMinute: 10,
      maxPages: 1,
      reviewNotes: null,
      capabilities: [...initial.capabilities.map((item) => ({
        capability: item.capability,
        allowed: false,
        permissionBasis: null,
        evidenceUrl: null
      })), {
        capability: 'applications.submit',
        allowed: true,
        permissionBasis: 'written_authorization',
        evidenceUrl: 'https://permissions.example.test/greenhouse'
      }]
    })).toThrow(/does not support/i);
  });
});
