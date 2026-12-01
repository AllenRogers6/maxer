import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPLOYER_BOARD_DIRECTORY } from '../employer-board-directory.js';
import { getDatabase } from './db/index.js';
import { addSource } from './jobs.js';
import { listEmployerBoardDirectory, searchEmployerBoardDirectory, setEmployerBoardEnabled } from './employer-boards.js';
import { importEmployerDiscoveries, recordEmployerDiscoveryFromJobPosting } from './employer-discovery.js';
import { getSourceAccessPolicy, saveSourceAccessPolicy } from './source-access.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let dataDirectory: string | undefined;

beforeAll(() => {
  dataDirectory = mkdtempSync(join(tmpdir(), 'maxer-employer-directory-'));
  process.env.MAXER_DATA_DIR = dataDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (dataDirectory) rmSync(dataDirectory, { recursive: true, force: true });
});

describe('searchable employer board directory', () => {
  it('filters static boards by provider, verification state, and configured connection', () => {
    const board = EMPLOYER_BOARD_DIRECTORY.find((entry) => entry.kind === 'greenhouse');
    expect(board).toBeTruthy();
    if (!board) return;
    const client = getDatabase().sqlite;
    const now = new Date().toISOString();
    addSource({ kind: 'greenhouse', displayName: board.name, identifier: board.identifier, enabled: false });
    client.prepare(`
      INSERT INTO employer_board_verifications
        (directory_id, provider, identifier, status, open_jobs, last_attempted_at, last_verified_at, last_error, updated_at)
      VALUES (?, ?, ?, 'live', 17, ?, ?, NULL, ?)
    `).run(board.id, board.kind, board.identifier, now, now, now);

    const live = searchEmployerBoardDirectory({
      query: board.name,
      provider: 'greenhouse',
      verification: 'live',
      page: 1,
      pageSize: 10
    });
    expect(live.total).toBe(1);
    expect(live.boards[0]).toMatchObject({
      id: board.id,
      configured: true,
      enabled: false,
      verificationStatus: 'live',
      openJobs: 17
    });

    const configured = searchEmployerBoardDirectory({ query: board.identifier, verification: 'configured' });
    expect(configured.boards.map((item) => item.id)).toContain(board.id);
    expect(searchEmployerBoardDirectory({ query: board.identifier, verification: 'empty' }).total).toBe(0);
  });

  it('searches WDC discoveries outside the dated static catalog without enabling them', () => {
    const client = getDatabase().sqlite;
    const domain = 'new-employer-careers.example';
    const sampleUrl = 'https://' + domain + '/careers/jobs/123';
    const now = new Date().toISOString();
    client.prepare(`
      INSERT INTO employer_board_discoveries (
        domain, sample_url, job_posting_records, samples_json, files_json, source_release,
        first_seen_at, last_seen_at, resolved_kind, resolved_identifier, resolution_status, last_resolved_at
      ) VALUES (?, ?, 3, ?, '[]', 'wdc-test-release', ?, ?, NULL, NULL, 'career_page_candidate', ?)
    `).run(domain, sampleUrl, JSON.stringify([sampleUrl]), now, now, now);

    const result = searchEmployerBoardDirectory({
      query: domain,
      provider: 'career_page',
      verification: 'unverified',
      page: 1,
      pageSize: 10
    });
    expect(result.total).toBe(1);
    expect(result.boards[0]?.id).toBe('wdc:' + domain);
    expect(result.boards[0]).toMatchObject({
      id: 'wdc:' + domain,
      name: domain,
      kind: 'career_page',
      careersUrl: sampleUrl,
      configured: false,
      enabled: false,
      verificationStatus: null
    });
  });

  it('keeps the newest WDC snapshot within a release and resets counts for a new release', () => {
    const client = getDatabase().sqlite;
    const domain = 'careers.audit-merge.example';
    expect(importEmployerDiscoveries({
      sourceRelease: 'release-a',
      candidates: [{
        domain,
        jobPostingRecords: 100,
        samples: ['https://' + domain + '/jobs/new'],
        files: ['new-snapshot.json']
      }]
    })).toBe(1);

    importEmployerDiscoveries({
      sourceRelease: 'release-a',
      candidates: [{
        domain,
        jobPostingRecords: 20,
        samples: ['https://' + domain + '/jobs/old'],
        files: ['old-snapshot.json']
      }]
    });
    let row = client.prepare(
      'SELECT sample_url AS sampleUrl, job_posting_records AS jobPostingRecords, samples_json AS samplesJson, files_json AS filesJson FROM employer_board_discoveries WHERE domain = ?'
    ).get(domain) as { sampleUrl: string; jobPostingRecords: number; samplesJson: string; filesJson: string } | undefined;
    expect(row).toMatchObject({
      sampleUrl: 'https://' + domain + '/jobs/new',
      jobPostingRecords: 100,
      samplesJson: JSON.stringify(['https://' + domain + '/jobs/new']),
      filesJson: JSON.stringify(['new-snapshot.json'])
    });

    importEmployerDiscoveries({
      sourceRelease: 'release-b',
      candidates: [{
        domain,
        jobPostingRecords: 3,
        samples: ['https://' + domain + '/jobs/released'],
        files: ['release-b.json']
      }]
    });
    row = client.prepare(
      'SELECT sample_url AS sampleUrl, job_posting_records AS jobPostingRecords, samples_json AS samplesJson, files_json AS filesJson, source_release AS sourceRelease FROM employer_board_discoveries WHERE domain = ?'
    ).get(domain) as { sampleUrl: string; jobPostingRecords: number; samplesJson: string; filesJson: string; sourceRelease: string } | undefined;
    expect(row).toMatchObject({
      sampleUrl: 'https://' + domain + '/jobs/released',
      jobPostingRecords: 3,
      samplesJson: JSON.stringify(['https://' + domain + '/jobs/released']),
      filesJson: JSON.stringify(['release-b.json']),
      sourceRelease: 'release-b'
    });
  });

  it('enriches new employer-directory entries from current ingested job postings', () => {
    const domain = recordEmployerDiscoveryFromJobPosting(
      'https://careers.retailco.example/jobs/store-associate-123',
      'RetailCo'
    );
    expect(domain).toBe('careers.retailco.example');
    const board = searchEmployerBoardDirectory({ query: 'RetailCo', verification: 'unverified' });
    expect(board.boards).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'wdc:careers.retailco.example',
        name: 'RetailCo',
        kind: 'career_page',
        careersUrl: 'https://careers.retailco.example/jobs/store-associate-123',
        nameFromSlug: false
      })
    ]));
    const stored = getDatabase().sqlite.prepare(
      'SELECT display_name AS displayName, name_source AS nameSource, canonical_careers_url AS careersUrl, job_posting_records AS postingCount FROM employer_board_discoveries WHERE domain = ?'
    ).get(domain) as { displayName: string; nameSource: string; careersUrl: string | null; postingCount: number };
    expect(stored).toEqual({ displayName: 'RetailCo', nameSource: 'job_posting', careersUrl: null, postingCount: 1 });
  });

  it('surfaces discovered shared-ATS tenants as separate searchable employer entries', () => {
    const source = addSource({
      kind: 'lever',
      displayName: 'RetailCo Careers',
      identifier: 'retailco-tenant',
      enabled: false
    });
    const result = searchEmployerBoardDirectory({
      query: 'RetailCo',
      provider: 'lever',
      verification: 'unverified',
      page: 1,
      pageSize: 10
    });
    expect(result.boards).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'source:' + source.id,
        name: 'RetailCo Careers',
        kind: 'lever',
        identifier: 'retailco-tenant',
        careersUrl: 'https://jobs.lever.co/retailco-tenant',
        configured: true,
        enabled: false,
        verificationStatus: null
      })
    ]));
  });

  it('can enable and disable a dynamically discovered generic career page', () => {
    const source = addSource({
      kind: 'public_page',
      displayName: 'New Employer Careers',
      identifier: 'https://careers.new-employer-example.com/',
      enabled: false
    });
    const policy = getSourceAccessPolicy(source.id);
    if (!policy) throw new Error('Test employer policy was not initialized.');
    const evidenceUrl = 'https://example.com/test-employer-permission';
    saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl,
      termsUrl: evidenceUrl,
      attributionText: 'Local test fixture only.',
      retentionDays: 1,
      requestsPerMinute: 10,
      maxPages: 5,
      reviewNotes: 'Synthetic employer directory fixture.',
      capabilities: policy.capabilities.map((item) => ({
        capability: item.capability,
        allowed: true,
        permissionBasis: 'written_authorization' as const,
        evidenceUrl
      }))
    });
    getDatabase().sqlite.prepare(
      'UPDATE source_configurations SET last_tested_at = ?, last_test_error = NULL WHERE id = ?'
    ).run(new Date().toISOString(), source.id);
    const enabled = setEmployerBoardEnabled('source:' + source.id, true);
    expect(enabled).toMatchObject({ sourceId: source.id, configured: true, enabled: true });
    const disabled = setEmployerBoardEnabled('source:' + source.id, false);
    expect(disabled).toMatchObject({ sourceId: source.id, configured: true, enabled: false });
  });

  it('does not enable an unreviewed career page when selected', () => {
    const entry = EMPLOYER_BOARD_DIRECTORY.find((item) =>
      item.kind === 'career_page' && !getDatabase().sqlite.prepare(
        'SELECT 1 FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)'
      ).get('public_page', item.careersUrl)
    );
    expect(entry).toBeTruthy();
    if (!entry) return;

    const result = setEmployerBoardEnabled(entry.id, true);
    expect(result).toMatchObject({
      configured: true,
      enabled: false,
      permissionStatus: 'unreviewed'
    });
  });

  it('does not misclassify shared ATS or job aggregator hosts as employers', () => {
    expect(recordEmployerDiscoveryFromJobPosting(
      'https://jobs.lever.co/retailco/123',
      'RetailCo'
    )).toBeNull();
    expect(recordEmployerDiscoveryFromJobPosting(
      'https://www.indeed.com/viewjob?jk=123',
      'RetailCo'
    )).toBeNull();
    expect(recordEmployerDiscoveryFromJobPosting(
      'https://boards-api.greenhouse.io/v1/boards/retailco/jobs/123',
      'RetailCo'
    )).toBeNull();
  });

});
