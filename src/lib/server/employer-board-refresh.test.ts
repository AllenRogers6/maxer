import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPLOYER_BOARD_DIRECTORY } from '../employer-board-directory.js';
import { getDatabase } from './db/index.js';
import { refreshEmployerBoardDirectory } from './employer-board-refresh.js';
import { addSource } from './jobs.js';
import type { RemoteJob, SourceConfig, SourceSearchOptions } from './sources.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let directory: string | undefined;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'maxer-employer-refresh-'));
  process.env.MAXER_DATA_DIR = directory;
  getDatabase();
});
afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (directory) rmSync(directory, { recursive: true, force: true });
});

const sampleJob: RemoteJob = {
  sourceJobId: 'verification-test-job',
  title: 'Verification test job',
  employerName: 'Verification test employer',
  locationText: null,
  employmentType: null,
  employmentRelationship: null,
  workArrangement: null,
  descriptionText: null,
  postedAt: null,
  sourceUrl: null,
  applyUrl: null
};

function firstRefreshCandidate() {
  const candidate = EMPLOYER_BOARD_DIRECTORY
    .filter((entry) => ['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'breezy', 'recruitee', 'teamtailor', 'workday', 'workable', 'personio'].includes(entry.kind))
    .toSorted((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))[0];
  if (!candidate) throw new Error('Expected an employer board refresh fixture.');
  return candidate;
}

describe('employer board freshness refresh', () => {
  it('persists live verification results for bounded batches', async () => {
    const fetcher = async (_config: SourceConfig, _options?: SourceSearchOptions) => [sampleJob];
    const result = await refreshEmployerBoardDirectory(1, fetcher);
    expect(result).toMatchObject({ checked: 1, live: 1, empty: 0, failed: 0 });
    const row = getDatabase().sqlite.prepare(
      'SELECT status, open_jobs AS openJobs, last_verified_at AS lastVerifiedAt FROM employer_board_verifications'
    ).get() as { status: string; openJobs: number; lastVerifiedAt: string | null };
    expect(row.status).toBe('live');
    expect(row.openJobs).toBe(1);
    expect(row.lastVerifiedAt).toBeTruthy();
  });

  it('marks the latest result unreachable and applies a 24-hour retry cooldown without losing prior counts', async () => {
    const candidate = firstRefreshCandidate();
    const client = getDatabase().sqlite;
    const original = client.prepare(
      'SELECT status, open_jobs AS openJobs, last_verified_at AS lastVerifiedAt FROM employer_board_verifications WHERE directory_id = ?'
    ).get(candidate.id) as { status: string; openJobs: number; lastVerifiedAt: string | null } | undefined;
    if (!original) throw new Error('Expected the original board verification record.');
    
    const stale = new Date(Date.now() - 31 * 86400000).toISOString();
    client.prepare(
      'UPDATE employer_board_verifications SET last_verified_at = ?, last_attempted_at = ? WHERE directory_id = ?'
    ).run(stale, stale, candidate.id);

    const failed = await refreshEmployerBoardDirectory(1, async () => {
      throw new Error('Simulated public board outage.');
    });
    expect(failed).toMatchObject({ checked: 1, failed: 1 });
    const afterFailure = client.prepare(
      'SELECT status, open_jobs AS openJobs, last_verified_at AS lastVerifiedAt, last_attempted_at AS lastAttemptedAt, last_error AS lastError FROM employer_board_verifications WHERE directory_id = ?'
    ).get(candidate.id) as { status: string; openJobs: number; lastVerifiedAt: string | null; lastAttemptedAt: string; lastError: string | null };
    expect(afterFailure.status).toBe('unreachable');
    expect(afterFailure.openJobs).toBe(original.openJobs);
    expect(afterFailure.lastVerifiedAt).toBe(stale);
    expect(afterFailure.lastError).toContain('Simulated public board outage.');

    const attempted: string[] = [];
    await refreshEmployerBoardDirectory(1, async (config) => {
      attempted.push(config.identifier);
      return [sampleJob];
    });
    expect(attempted).not.toContain(candidate.identifier);
    expect(Date.parse(afterFailure.lastAttemptedAt)).toBeGreaterThan(Date.now() - 60_000);
  });
  it('records discovery timeouts, releases the lease, and recovers on a later retry', async () => {
    const client = getDatabase().sqlite;
    const domain = 'provider-timeout.refresh-test.example';
    const sampleUrl = 'https://' + domain + '/jobs/123';
    const timestamp = new Date().toISOString();
    client.prepare(
      'INSERT INTO employer_board_discoveries (domain, sample_url, job_posting_records, samples_json, files_json, source_release, first_seen_at, last_seen_at) ' +
      "VALUES (?, ?, 1, ?, '[]', 'outage-fixture', ?, ?)"
    ).run(domain, sampleUrl, JSON.stringify([sampleUrl]), timestamp, timestamp);

    const failed = await refreshEmployerBoardDirectory(20, async () => [], async () => {
      throw new Error('Simulated discovery-provider timeout.');
    });
    expect(failed.failed).toBeGreaterThan(0);
    const afterFailure = client.prepare(
      'SELECT status, last_error AS lastError FROM employer_board_verifications WHERE directory_id = ?'
    ).get('wdc:' + domain) as { status: string; lastError: string };
    expect(afterFailure).toMatchObject({
      status: 'unreachable',
      lastError: 'Simulated discovery-provider timeout.'
    });
    expect(client.prepare(
      'SELECT directory_id FROM employer_board_verification_leases WHERE directory_id = ?'
    ).get('wdc:' + domain)).toBeUndefined();

    const staleAttempt = new Date(Date.now() - 2 * 86400000).toISOString();
    client.prepare(
      'UPDATE employer_board_verifications SET last_attempted_at = ? WHERE directory_id = ?'
    ).run(staleAttempt, 'wdc:' + domain);

    const recovered = await refreshEmployerBoardDirectory(20, async () => [], async (url, verifiedDomain) => ({
      companyName: 'Recovered Test Employer',
      nameSource: 'page_title',
      canonicalCareersUrl: 'https://' + verifiedDomain + '/careers',
      detectedBoard: null,
      openJobs: 0
    }));
    expect(recovered.empty).toBeGreaterThan(0);
    const afterRecovery = client.prepare(
      'SELECT status, last_error AS lastError, last_verified_at AS lastVerifiedAt FROM employer_board_verifications WHERE directory_id = ?'
    ).get('wdc:' + domain) as { status: string; lastError: string | null; lastVerifiedAt: string | null };
    expect(afterRecovery.status).toBe('empty');
    expect(afterRecovery.lastError).toBeNull();
    expect(afterRecovery.lastVerifiedAt).toBeTruthy();
  });

  it('refreshes enabled enterprise tenants only after every read capability has approved evidence', async () => {
    const source = addSource({
      kind: 'bamboohr',
      displayName: '!ZZZ Refresh Test Tenant',
      identifier: 'https://refresh-test.bamboohr.com/careers/list'
    });
    const client = getDatabase().sqlite;
    const policy = client.prepare('SELECT id FROM source_access_policies WHERE source_configuration_id = ?')
      .get(source.id) as { id: string };
    client.prepare('UPDATE source_configurations SET enabled = 1 WHERE id = ?').run(source.id);
    client.prepare("UPDATE source_access_policies SET status = 'approved', evidence_url = 'https://refresh-test.bamboohr.com/terms' WHERE id = ?").run(policy.id);
    client.prepare("UPDATE source_access_capabilities SET allowed = 1, permission_basis = 'written_authorization', evidence_url = 'https://refresh-test.bamboohr.com/terms' WHERE policy_id = ?").run(policy.id);

    const attempted: string[] = [];
    const result = await refreshEmployerBoardDirectory(20, async (config) => {
      attempted.push(config.id);
      return [sampleJob];
    });
    expect(result.checked).toBeGreaterThan(0);
    expect(attempted).toContain(source.id);
    const verification = client.prepare(
      "SELECT status FROM employer_board_verifications WHERE directory_id = ?"
    ).get('source:' + source.id) as { status: string };
    expect(verification.status).toBe('live');
  });

  it('automatically verifies newly imported WDC employers and records enriched metadata', async () => {
    const client = getDatabase().sqlite;
    const domain = 'candidate.refresh-test.example';
    const sampleUrl = 'https://' + domain + '/jobs/123';
    const now = new Date().toISOString();
    client.prepare(
      'INSERT INTO employer_board_discoveries (domain, sample_url, job_posting_records, samples_json, files_json, source_release, first_seen_at, last_seen_at) ' +
      'VALUES (?, ?, 4, ?, \'[]\', \'wdc-test\', ?, ?)'
    ).run(domain, sampleUrl, JSON.stringify([sampleUrl]), now, now);

    const verified: string[] = [];
    const result = await refreshEmployerBoardDirectory(1, async (config) => {
      verified.push(config.kind + ':' + config.identifier);
      return [sampleJob];
    }, async () => ({
      companyName: 'RetailCo',
      nameSource: 'open_graph',
      canonicalCareersUrl: 'https://' + domain + '/careers',
      detectedBoard: { kind: 'greenhouse', identifier: 'retailco' },
      openJobs: null
    }));
    expect(result).toMatchObject({ checked: 1, live: 1, empty: 0, failed: 0 });
    expect(verified).toContain('greenhouse:retailco');
    const discovery = client.prepare(
      'SELECT display_name AS displayName, canonical_careers_url AS careersUrl, resolved_kind AS resolvedKind, resolved_identifier AS resolvedIdentifier, resolution_status AS resolutionStatus FROM employer_board_discoveries WHERE domain = ?'
    ).get(domain);
    expect(discovery).toEqual({
      displayName: 'RetailCo',
      careersUrl: 'https://' + domain + '/careers',
      resolvedKind: 'greenhouse',
      resolvedIdentifier: 'retailco',
      resolutionStatus: 'provider_detected'
    });
    const verification = client.prepare(
      'SELECT status, open_jobs AS openJobs FROM employer_board_verifications WHERE directory_id = ?'
    ).get('wdc:' + domain);
    expect(verification).toEqual({ status: 'live', openJobs: 1 });
  });

  it('automatically verifies enabled shared-ATS tenants discovered outside the static catalog', async () => {
    const source = addSource({
      kind: 'lever',
      displayName: 'ZZZ Shared ATS Refresh Tenant',
      identifier: 'refresh-shared-ats-tenant',
      enabled: true
    });
    const attempted: string[] = [];
    const result = await refreshEmployerBoardDirectory(1, async (config) => {
      attempted.push(config.id);
      return [sampleJob];
    });
    expect(result).toMatchObject({ checked: 1, live: 1, failed: 0 });
    expect(attempted).toContain(source.id);
    const verification = getDatabase().sqlite.prepare(
      'SELECT status, open_jobs AS openJobs FROM employer_board_verifications WHERE directory_id = ?'
    ).get('source:' + source.id);
    expect(verification).toEqual({ status: 'live', openJobs: 1 });
  });

});
