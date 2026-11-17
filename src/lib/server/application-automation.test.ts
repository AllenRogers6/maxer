import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { APPLICATION_CAPABILITIES, listApplicationAdapters, saveApplicationAdapter } from './application-automation.js';
import { APPLICATION_ADAPTER_IDS, DEFAULT_APPLICATION_ADAPTER_CAPABILITIES } from '../application-adapters.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-adapters-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.exec('DELETE FROM application_adapters; DELETE FROM audit_events;');
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('employer application permission registry', () => {
  it('keeps unreviewed capabilities non-approved by default', () => {
    const adapter = saveApplicationAdapter({
      platformId: 'greenhouse',
      employerName: 'Example Employer',
      host: 'boards.greenhouse.io',
      capabilities: ['open', 'autofill'],
      permissionConfirmed: false
    });
    expect(adapter.permissionStatus).toBe('declared');
    expect(adapter.allowedCapabilities).toEqual(['open', 'autofill']);
    expect(adapter.allowedCapabilities).not.toContain('submit');
    expect(listApplicationAdapters()).toHaveLength(1);
  });

  it('accepts employer-specific hosts across all six ATS adapters', () => {
    const hosts = [
      ['greenhouse', 'job-boards.eu.greenhouse.io'],
      ['lever', 'jobs.eu.lever.co'],
      ['ashby', 'jobs.ashbyhq.com'],
      ['workday', 'nvidia.wd5.myworkdayjobs.com'],
      ['icims', 'careers-example.icims.com'],
      ['smartrecruiters', 'jobs.smartrecruiters.com']
    ] as const;
    expect(APPLICATION_ADAPTER_IDS).toHaveLength(6);
    for (const [platformId, host] of hosts) {
      expect(saveApplicationAdapter({
        platformId, employerName: 'Example Employer', host,
        capabilities: ['open'], permissionConfirmed: false
      }).platformId).toBe(platformId);
    }
  });

  it('rejects a host outside the selected platform', () => {
    expect(() => saveApplicationAdapter({
      platformId: 'greenhouse',
      employerName: 'Example Employer',
      host: 'jobs.lever.co',
      capabilities: ['open'],
      permissionConfirmed: false
    })).toThrow('host does not match');
  });

  it('approves submission only with explicit permission evidence for the exact employer host', () => {
    const adapter = saveApplicationAdapter({
      platformId: 'greenhouse',
      employerName: 'Example Employer',
      host: 'boards.greenhouse.io',
      capabilities: ['open', 'submit'],
      permissionConfirmed: true,
      evidenceUrl: 'https://example.com/terms',
      permissionNotes: 'Employer documentation permits application form submission.'
    });
    expect(adapter.permissionStatus).toBe('approved');
    expect(adapter.host).toBe('boards.greenhouse.io');
    expect(adapter.allowedCapabilities).toContain('submit');
  });

  it('keeps automatic submission disabled in the default capability set', () => {
    expect(DEFAULT_APPLICATION_ADAPTER_CAPABILITIES).toEqual(['open', 'autofill', 'screening']);
    expect(DEFAULT_APPLICATION_ADAPTER_CAPABILITIES).not.toContain('submit');
  });

  it('exposes submission only as a separately permissioned capability', () => {
    expect(APPLICATION_CAPABILITIES).toEqual(['open', 'autofill', 'attach_documents', 'screening', 'submit']);
    expect(() => saveApplicationAdapter({
      platformId: 'greenhouse',
      employerName: 'Example Employer',
      host: 'boards.greenhouse.io',
      capabilities: ['upload'] as never,
      permissionConfirmed: true,
      evidenceUrl: 'https://example.com/terms',
      permissionNotes: 'Not allowed'
    })).toThrow('Unsupported application capability');
  });
});
