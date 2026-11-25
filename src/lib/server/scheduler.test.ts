import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addSource, updateSourceEnabled } from './jobs.js';
import { getSourceAccessPolicy, saveSourceAccessPolicy } from './source-access.js';
import { claimDueSourceCrawl, completeSourceCrawl, getSearchSchedule, updateSearchSchedule } from './scheduler.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-scheduler-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function resetCrawlState(): void {
  const client = getDatabase().sqlite;
  updateSearchSchedule(false, 60);
  client.prepare('UPDATE source_configurations SET enabled = 0').run();
  client.prepare('DELETE FROM source_crawl_host_state').run();
  client.prepare('DELETE FROM source_crawl_state').run();
  client.prepare("UPDATE source_crawl_control SET next_start_at = NULL, lease_owner = NULL, lease_expires_at = NULL WHERE id = 'primary'").run();
}

describe('tiered source crawler', () => {
  it('runs distinct hosts concurrently and limits overlapping crawls per host', () => {
    resetCrawlState();
    const client = getDatabase().sqlite;
    const first = addSource({ kind: 'greenhouse', displayName: 'Crawl First Greenhouse', identifier: 'crawl-first-board' });
    const second = addSource({ kind: 'lever', displayName: 'Crawl Lever Board', identifier: 'crawl-second-board' });
    const third = addSource({ kind: 'greenhouse', displayName: 'Crawl Second Greenhouse', identifier: 'crawl-third-board' });
    updateSearchSchedule(true, 60);
    const now = Date.now();

    const firstTask = claimDueSourceCrawl('worker-one', now);
    expect(firstTask?.sourceId).toBe(first.id);

    const otherHostTask = claimDueSourceCrawl('worker-two', now);
    expect(otherHostTask?.sourceId).toBe(second.id);

    expect(claimDueSourceCrawl('worker-three', now + 1000)).toBeNull();

    const sameHostTask = claimDueSourceCrawl('worker-three', now + 3000);
    expect(sameHostTask?.sourceId).toBe(third.id);
    expect(sameHostTask?.sourceId).not.toBe(firstTask?.sourceId);

    completeSourceCrawl(firstTask!, 'worker-one', { success: true, jobsReturned: 35, jobsRelevant: 12 }, now + 4000);
    completeSourceCrawl(otherHostTask!, 'worker-two', { success: true, jobsReturned: 10, jobsRelevant: 4 }, now + 4000);
    completeSourceCrawl(sameHostTask!, 'worker-three', { success: true, jobsReturned: 4, jobsRelevant: 2 }, now + 4000);

    const state = client.prepare('SELECT crawl_tier AS tier FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(first.id) as { tier: string };
    expect(state.tier).toBe('hot');
    updateSearchSchedule(false, 60);
  });


  it('shares the JazzHR vendor API host limit across employer tenants', () => {
    resetCrawlState();
    const first = addSource({
      kind: 'jazzhr',
      displayName: 'JazzHR Tenant One',
      identifier: 'https://tenant-one.applytojob.com/apply',
      enabled: true
    });
    const second = addSource({
      kind: 'jazzhr',
      displayName: 'JazzHR Tenant Two',
      identifier: 'https://tenant-two.applytojob.com/apply',
      enabled: true
    });
    const third = addSource({
      kind: 'jazzhr',
      displayName: 'JazzHR Tenant Three',
      identifier: 'https://tenant-three.applytojob.com/apply',
      enabled: true
    });
    const tenants = [
      { source: first, identifier: 'https://tenant-one.applytojob.com/apply' },
      { source: second, identifier: 'https://tenant-two.applytojob.com/apply' },
      { source: third, identifier: 'https://tenant-three.applytojob.com/apply' }
    ];
    for (const { source, identifier } of tenants) {
      const initial = getSourceAccessPolicy(source.id)!;
      const evidenceUrl = new URL('/terms', identifier).toString();
      saveSourceAccessPolicy(source.id, {
        status: 'approved',
        evidenceUrl,
        termsUrl: evidenceUrl,
        attributionText: null,
        retentionDays: 90,
        requestsPerMinute: 4,
        maxPages: 20,
        reviewNotes: 'Explicit test authorization for the tenant fixture.',
        approvalExpiresAt: new Date(Date.now() + 60000).toISOString(),
        capabilities: initial.capabilities.map((item) => ({
          capability: item.capability,
          allowed: true,
          permissionBasis: 'written_authorization',
          evidenceUrl
        }))
      });
      expect(updateSourceEnabled(source.id, true)).toBe(true);
    }
    updateSearchSchedule(true, 60);
    const now = Date.now();
    const firstTask = claimDueSourceCrawl('worker-one', now);
    expect(firstTask?.sourceId).toBe(first.id);
    const secondTask = claimDueSourceCrawl('worker-two', now + 3000);
    expect(secondTask?.sourceId).toBe(second.id);
    expect(claimDueSourceCrawl('worker-three', now + 6000)).toBeNull();
    completeSourceCrawl(firstTask!, 'worker-one', { success: true, jobsReturned: 1 }, now + 7000);
    completeSourceCrawl(secondTask!, 'worker-two', { success: true, jobsReturned: 1 }, now + 7000);
    updateSearchSchedule(false, 60);
    expect(third.id).not.toBe(firstTask?.sourceId);
  });

  it('does not schedule tenant ATS sources after approval expires', () => {
    resetCrawlState();
    const source = addSource({
      kind: 'bamboohr',
      displayName: 'Expired BambooHR Tenant',
      identifier: 'https://expired-tenant.bamboohr.com/careers/list',
      enabled: true
    });
    const initial = getSourceAccessPolicy(source.id)!;
    const evidenceUrl = 'https://expired-tenant.bamboohr.com/terms';
    const approved = saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl,
      termsUrl: evidenceUrl,
      attributionText: null,
      retentionDays: 90,
      requestsPerMinute: 4,
      maxPages: 20,
      reviewNotes: 'Temporary tenant authorization.',
      approvalExpiresAt: new Date(Date.now() + 60000).toISOString(),
      capabilities: initial.capabilities.map((item) => ({
        capability: item.capability,
        allowed: true,
        permissionBasis: 'written_authorization',
        evidenceUrl
      }))
    });
    getDatabase().sqlite.prepare('UPDATE source_access_policies SET approval_expires_at = ? WHERE id = ?')
      .run(new Date(Date.now() - 1000).toISOString(), approved.id);
    updateSearchSchedule(true, 60);
    expect(claimDueSourceCrawl('worker-expired-source')).toBeNull();
    updateSearchSchedule(false, 60);
  });

  it('backs a board off weekly after five consecutive fetch failures', () => {
    resetCrawlState();
    const source = addSource({ kind: 'greenhouse', displayName: 'Dead Board', identifier: 'dead-crawl-board' });
    const client = getDatabase().sqlite;
    const now = Date.now();
    client.prepare(`
      INSERT INTO source_crawl_state (
        source_configuration_id, crawl_tier, next_crawl_at, consecutive_failures, updated_at
      ) VALUES (?, 'active', ?, 4, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now).toISOString());
    updateSearchSchedule(true, 60);
    const task = claimDueSourceCrawl('worker', now);
    expect(task?.consecutiveFailures).toBe(4);
    completeSourceCrawl(task!, 'worker', { success: false, jobsReturned: 0, error: 'Board unavailable.' }, now);
    const state = client.prepare('SELECT crawl_tier AS tier, consecutive_failures AS failures, next_crawl_at AS nextCrawlAt FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { tier: string; failures: number; nextCrawlAt: string };
    expect(state.tier).toBe('cold');
    expect(state.failures).toBe(5);
    const retryDelay = Date.parse(state.nextCrawlAt) - now;
    expect(retryDelay).toBeGreaterThanOrEqual(5 * 24 * 60 * 60 * 1000);
    expect(retryDelay).toBeLessThanOrEqual(9 * 24 * 60 * 60 * 1000);
    updateSearchSchedule(false, 60);
  });

  it('does not promote high-volume but irrelevant boards to the hot tier', () => {
    resetCrawlState();
    const source = addSource({ kind: 'greenhouse', displayName: 'Irrelevant Board', identifier: 'irrelevant-crawl-board' });
    const now = Date.now();
    const client = getDatabase().sqlite;
    client.prepare(`
      INSERT INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, updated_at)
      VALUES (?, 'active', ?, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now).toISOString());
    updateSearchSchedule(true, 60);
    const task = claimDueSourceCrawl('worker', now);
    expect(task?.sourceId).toBe(source.id);
    completeSourceCrawl(task!, 'worker', { success: true, jobsReturned: 80, jobsRelevant: 1 }, now);
    const state = client.prepare('SELECT crawl_tier AS tier FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { tier: string };
    expect(state.tier).toBe('active');
    updateSearchSchedule(false, 60);
  });

  it('moves quiet sources to weekly crawls after three empty results', () => {
    resetCrawlState();
    const source = addSource({ kind: 'greenhouse', displayName: 'Quiet Board', identifier: 'quiet-crawl-board' });
    const client = getDatabase().sqlite;
    const now = Date.now();
    client.prepare(`
      INSERT INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, zero_job_streak, updated_at)
      VALUES (?, 'active', ?, 2, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now).toISOString());
    updateSearchSchedule(true, 60);
    const claimed = claimDueSourceCrawl('worker', now);
    expect(claimed?.sourceId).toBe(source.id);
    completeSourceCrawl({ ...claimed!, zeroJobStreak: 2 }, 'worker', { success: true, jobsReturned: 0 }, now);
    const state = client.prepare('SELECT crawl_tier AS tier, zero_job_streak AS zeroStreak, next_crawl_at AS nextCrawlAt FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { tier: string; zeroStreak: number; nextCrawlAt: string };
    expect(state.tier).toBe('cold');
    expect(state.zeroStreak).toBe(3);
    expect(Date.parse(state.nextCrawlAt)).toBe(now + 7 * 24 * 60 * 60 * 1000);
    updateSearchSchedule(false, 60);
  });

  it('backs off consecutive failures without disabling an employer board', () => {
    resetCrawlState();
    const source = addSource({ kind: 'greenhouse', displayName: 'Unstable Board', identifier: 'unstable-crawl-board' });
    const client = getDatabase().sqlite;
    const now = Date.now();
    client.prepare(`
      INSERT INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, updated_at)
      VALUES (?, 'active', ?, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now).toISOString());
    updateSearchSchedule(true, 60);
    const task = claimDueSourceCrawl('worker', now);
    expect(task?.sourceId).toBe(source.id);
    completeSourceCrawl(task!, 'worker', { success: false, jobsReturned: 0, error: 'Upstream unavailable.' }, now);
    const state = client.prepare('SELECT consecutive_failures AS failures, next_crawl_at AS nextCrawlAt FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { failures: number; nextCrawlAt: string };
    expect(state.failures).toBe(1);
    const retryDelay = Date.parse(state.nextCrawlAt) - now;
    expect(retryDelay).toBeGreaterThanOrEqual(11 * 60 * 1000);
    expect(retryDelay).toBeLessThanOrEqual(19 * 60 * 1000);
    expect(client.prepare('SELECT enabled FROM source_configurations WHERE id = ?').get(source.id)).toEqual({ enabled: 1 });
    expect(getSearchSchedule().lastError).toBe('Upstream unavailable.');
    updateSearchSchedule(false, 60);
  });

  it('eventually seeds enabled boards beyond the first fifty', () => {
    resetCrawlState();
    const sources = Array.from({ length: 51 }, (_, index) => addSource({
      kind: 'greenhouse',
      displayName: 'Queued Board ' + index,
      identifier: 'queued-board-' + index
    }));
    updateSearchSchedule(true, 60);
    const client = getDatabase().sqlite;
    const first = claimDueSourceCrawl('worker-one');
    expect(first).not.toBeNull();
    const initialCount = (client.prepare('SELECT COUNT(*) AS count FROM source_crawl_state').get() as { count: number }).count;
    expect(initialCount).toBe(50);
    completeSourceCrawl(first!, 'worker-one', { success: true, jobsReturned: 0 });
    const second = claimDueSourceCrawl('worker-two', Date.now() + 16000);
    expect(second).not.toBeNull();
    const allQueuedCount = (client.prepare('SELECT COUNT(*) AS count FROM source_crawl_state').get() as { count: number }).count;
    expect(allQueuedCount).toBe(51);
    updateSearchSchedule(false, 60);
    expect(sources).toHaveLength(51);
  });

  it('does not claim or schedule board work while automatic crawling is disabled', () => {
    resetCrawlState();
    expect(claimDueSourceCrawl('worker')).toBeNull();
    expect(getSearchSchedule().enabled).toBe(false);
  });
});


describe('permanent dead-board pruning', () => {
  it('disables a source after three consecutive HTTP 404 responses', () => {
    resetCrawlState();
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Permanently Removed Board',
      identifier: 'permanently-removed-board'
    });
    const client = getDatabase().sqlite;
    const now = Date.now();
    const task = {
      sourceId: source.id,
      sourceKind: 'greenhouse',
      sourceName: 'Permanently Removed Board',
      identifier: 'permanently-removed-board',
      crawlTier: 'active' as const,
      consecutiveFailures: 0,
      zeroJobStreak: 0,
      intervalMinutes: 60
    };
    client.prepare(`
      INSERT INTO source_crawl_state (
        source_configuration_id, crawl_tier, next_crawl_at, lease_owner, lease_expires_at, updated_at
      ) VALUES (?, 'active', ?, 'dead-board-test', ?, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now + 60000).toISOString(), new Date(now).toISOString());

    for (let failure = 0; failure < 3; failure++) {
      client.prepare('UPDATE source_crawl_state SET lease_owner = ?, lease_expires_at = ? WHERE source_configuration_id = ?')
        .run('dead-board-test', new Date(now + 60000 + failure * 1000).toISOString(), source.id);
      completeSourceCrawl(
        { ...task, consecutiveFailures: failure },
        'dead-board-test',
        { success: false, jobsReturned: 0, error: 'Source returned HTTP 404.' },
        now + failure * 1000
      );
    }

    expect(client.prepare('SELECT enabled FROM source_configurations WHERE id = ?').get(source.id))
      .toEqual({ enabled: 0 });
    expect(client.prepare('SELECT last_error_code AS errorCode FROM source_configurations WHERE id = ?').get(source.id))
      .toEqual({ errorCode: 'PERMANENTLY_UNAVAILABLE' });
  });
});
