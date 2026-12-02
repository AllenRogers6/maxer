import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { getSourceAccessDefaults, saveSourceAccessDefaults } from './source-access.js';
import { addManualJob } from './jobs.js';
import { clusterSourceKey } from './cluster.js';
import { listLocalFederatedSourceTombstones } from './federated-job-tombstones.js';
import {
  addCustomFeed,
  fetchCustomFeedJobs,
  listCustomFeeds,
  listCustomFeedHealthHistory,
  listCustomFeedHealthHistories,
  MAX_CUSTOM_FEED_HEALTH_EVENTS,
  pruneCustomFeedHealthEvents,
  parseCustomFeedContent,
  removeCustomFeed,
  recordCustomFeedCheck,
  saveCustomFeedPermissions,
  updateCustomFeed
} from './custom-feeds.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalClusterNodeId = process.env.MAXER_CLUSTER_NODE_ID;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-custom-feeds-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  process.env.MAXER_CLUSTER_NODE_ID = 'custom-feeds-test-node';
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalClusterNodeId === undefined) delete process.env.MAXER_CLUSTER_NODE_ID;
  else process.env.MAXER_CLUSTER_NODE_ID = originalClusterNodeId;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('custom feed parsing', () => {
  it('normalizes RSS job entries and safe posting links', () => {
    const jobs = parseCustomFeedContent(`<?xml version="1.0"?>
      <rss version="2.0"><channel><item>
        <guid>rss-101</guid>
        <title>Customer Support Associate</title>
        <link>https://jobs.example.net/roles/101</link>
        <description><![CDATA[Assist customers with account questions.]]></description>
        <pubDate>Wed, 11 Nov 2026 12:00:00 GMT</pubDate>
        <company>Example Services</company>
        <location>Minneapolis, MN</location>
        <employment_type>Full-time</employment_type>
      </item></channel></rss>`, 'rss', 'Example Feed');

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'rss-101',
      title: 'Customer Support Associate',
      employerName: 'Example Services',
      locationText: 'Minneapolis, MN',
      employmentType: 'fulltime',
      sourceUrl: 'https://jobs.example.net/roles/101'
    });
  });

  it('preserves long HTML descriptions and their paragraph boundaries', () => {
    const description = '<p>Role overview</p><p>Key responsibilities</p>' + 'Detailed work. '.repeat(2400);
    const jobs = parseCustomFeedContent(JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      items: [{
        id: 'long-description',
        title: 'Long Description Role',
        url: 'https://jobs.example.net/roles/long-description',
        content_html: description
      }]
    }), 'json', 'Example Feed');

    expect(jobs[0]?.descriptionText?.length).toBeGreaterThan(30000);
    expect(jobs[0]?.descriptionText).toContain('Role overview');
    expect(jobs[0]?.descriptionText).toContain('Key responsibilities');
    expect(jobs[0]?.descriptionText).toContain('\n\n');
  });

  it('parses Atom entries and link attributes', () => {
    const jobs = parseCustomFeedContent(`<feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <id>atom-202</id>
        <title>Warehouse Associate</title>
        <link rel="alternate" href="https://jobs.example.net/roles/202" />
        <summary>Warehouse and inventory duties.</summary>
        <updated>2026-11-11T12:00:00Z</updated>
      </entry>
    </feed>`, 'atom', 'Warehouse Board');

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'atom-202',
      title: 'Warehouse Associate',
      employerName: 'Warehouse Board',
      sourceUrl: 'https://jobs.example.net/roles/202'
    });
  });

  it('parses JSON Feed items', () => {
    const jobs = parseCustomFeedContent(JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      items: [{
        id: 'json-303',
        title: 'IT Help Desk Technician',
        url: 'https://jobs.example.net/roles/303',
        content_text: 'Provide end-user support.',
        date_published: '2026-11-11T12:00:00Z',
        employment_type: 'Part-time',
        location: 'Bloomington, MN'
      }]
    }), 'json', 'IT Feed');

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'json-303',
      title: 'IT Help Desk Technician',
      employmentType: 'parttime',
      locationText: 'Bloomington, MN'
    });
  });

  it('rejects XML document type and entity declarations', () => {
    expect(() => parseCustomFeedContent('<!DOCTYPE rss [<!ENTITY x "y">]><rss/>', 'rss'))
      .toThrow(/document type or entity declarations/i);
  });

  it('ignores non-job entries without a title', () => {
    const jobs = parseCustomFeedContent('<rss><channel><item><guid>no-title</guid></item></channel></rss>', 'rss');
    expect(jobs).toEqual([]);
  });
});

describe('custom feed configuration', () => {
  it('saves feeds disabled and requires a successful test before enabling', () => {
    const feed = addCustomFeed({
      displayName: 'My Custom Feed',
      feedUrl: 'https://feeds.example.net/jobs.xml',
      feedFormat: 'auto',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });

    expect(feed.enabled).toBe(false);
    expect(feed.accessConfirmed).toBe(true);
    expect(listCustomFeeds()).toHaveLength(1);
    expect(() => updateCustomFeed(feed.id, { enabled: true })).toThrow(/test and preview/i);
    recordCustomFeedCheck(feed.id, { checkedAt: new Date().toISOString(), jobCount: 3, error: null });
    expect(updateCustomFeed(feed.id, { enabled: true })).toBe(true);
    expect(listCustomFeeds()[0]?.enabled).toBe(true);
    expect(removeCustomFeed(feed.id)).toBe(true);
    expect(listCustomFeeds()).toHaveLength(0);
  });

  it('prunes custom feed health history to the newest global cap', () => {
    const first = addCustomFeed({
      displayName: 'First retention feed',
      feedUrl: 'https://feeds.example.net/first-retention.json',
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    const second = addCustomFeed({
      displayName: 'Second retention feed',
      feedUrl: 'https://feeds.example.net/second-retention.json',
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    const insertedIds: number[] = [];
    for (let index = 0; index < 4; index += 1) {
      recordCustomFeedCheck(index % 2 === 0 ? first.id : second.id, {
        checkedAt: new Date(Date.UTC(2026, 1, 1, 0, index)).toISOString(),
        jobCount: index,
        error: null
      });
      const row = getDatabase().sqlite.prepare(
        'SELECT id FROM custom_feed_health_events ORDER BY id DESC LIMIT 1'
      ).get() as { id: number };
      insertedIds.push(row.id);
    }

    pruneCustomFeedHealthEvents(2);
    const retained = getDatabase().sqlite.prepare(
      'SELECT id FROM custom_feed_health_events ORDER BY id'
    ).all() as Array<{ id: number }>;
    expect(retained.map((row) => row.id)).toEqual(insertedIds.slice(-2));
    expect(MAX_CUSTOM_FEED_HEALTH_EVENTS).toBe(12_000);
  });

  it('records the initial test performed when a custom feed is created', () => {
    const feed = addCustomFeed({
      displayName: 'Initial Health Check',
      feedUrl: 'https://feeds.example.net/initial-health.xml',
      feedFormat: 'auto',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true,
      initialTest: {
        checkedAt: '2026-12-02T12:00:00.000Z',
        durationMs: 340,
        jobCount: 7,
        detectedFormat: 'atom'
      }
    });

    expect(feed.lastCheckedAt).toBe('2026-12-02T12:00:00.000Z');
    expect(feed.lastJobCount).toBe(7);
    recordCustomFeedCheck(feed.id, {
      checkedAt: '2026-12-02T12:01:00.000Z',
      durationMs: 15,
      jobCount: 0,
      error: '   '
    });
    expect(listCustomFeedHealthHistory(feed.id).events[0]).toMatchObject({
      status: 'failure',
      errorMessage: 'Feed check failed.'
    });
    expect(listCustomFeedHealthHistory(feed.id).events[1]).toMatchObject({
      status: 'success',
      checkedAt: '2026-12-02T12:00:00.000Z',
      durationMs: 340,
      jobCount: 7,
      detectedFormat: 'atom',
      errorMessage: null
    }]);
  });

  it('keeps bounded, paginated custom feed health history and cascades it on deletion', () => {
    const feed = addCustomFeed({
      displayName: 'Health History Feed',
      feedUrl: 'https://feeds.example.net/health-history.xml',
      feedFormat: 'auto',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });

    for (let index = 0; index < 102; index += 1) {
      recordCustomFeedCheck(feed.id, {
        checkedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
        durationMs: index * 10,
        jobCount: index,
        detectedFormat: 'rss',
        error: index % 2 === 0 ? null : 'Feed request failed'
      });
    }

    const count = getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM custom_feed_health_events WHERE feed_id = ?'
    ).get(feed.id) as { count: number };
    expect(count.count).toBe(100);

    const recent = listCustomFeedHealthHistory(feed.id, 2);
    expect(recent.events).toHaveLength(2);
    expect(recent.events[0]).toMatchObject({
      status: 'failure',
      durationMs: 1010,
      jobCount: 101,
      detectedFormat: 'rss',
      errorMessage: 'Feed request failed'
    });
    expect(recent.hasMore).toBe(true);

    const older = listCustomFeedHealthHistory(feed.id, 2, recent.events[1]?.id);
    expect(older.events).toHaveLength(2);
    expect(older.events[0]?.id).toBeLessThan(recent.events[1]?.id ?? Infinity);

    expect(removeCustomFeed(feed.id)).toBe(true);
    expect(getDatabase().sqlite.prepare(
      'SELECT 1 FROM custom_feed_health_events WHERE feed_id = ? LIMIT 1'
    ).get(feed.id)).toBeUndefined();
  });

  it('loads recent health histories for many feeds in one grouped result', () => {
    const first = addCustomFeed({
      displayName: 'First History Feed',
      feedUrl: 'https://feeds.example.net/first-history.xml',
      feedFormat: 'rss',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    const second = addCustomFeed({
      displayName: 'Second History Feed',
      feedUrl: 'https://feeds.example.net/second-history.xml',
      feedFormat: 'rss',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    recordCustomFeedCheck(first.id, {
      checkedAt: '2026-01-01T00:00:00.000Z',
      jobCount: 2,
      error: null
    });
    recordCustomFeedCheck(second.id, {
      checkedAt: '2026-01-01T00:01:00.000Z',
      jobCount: 1,
      error: 'Feed timed out'
    });

    expect(listCustomFeedHealthHistories([first.id, second.id, first.id], 5)).toEqual({
      [first.id]: {
        events: [expect.objectContaining({ status: 'success', jobCount: 2 })],
        hasMore: false
      },
      [second.id]: {
        events: [expect.objectContaining({ status: 'failure', errorMessage: 'Feed timed out' })],
        hasMore: false
      }
    });
    expect(listCustomFeedHealthHistories([], 5)).toEqual({});
  });

  it('publishes a source tombstone and removes orphaned postings when a custom feed is deleted', () => {
    const feedUrl = 'https://feeds.example.net/deleted-source.xml';
    const feed = addCustomFeed({
      displayName: 'Deleted Source Feed',
      feedUrl,
      feedFormat: 'rss',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    const job = addManualJob({
      title: 'Feed-owned job',
      employerName: 'Feed employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.net/feed-owned'
    });
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare('UPDATE job_postings SET manual_url = NULL WHERE id = ?').run(job.id);
    getDatabase().sqlite.prepare(
      'INSERT INTO custom_feed_job_records (id, feed_id, job_posting_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('feed-delete-record', feed.id, job.id, 'feed-job-1',
      'https://jobs.example.net/feed-owned', null, now);

    expect(removeCustomFeed(feed.id)).toBe(true);
    expect(getDatabase().sqlite.prepare('SELECT 1 FROM custom_feeds WHERE id = ?').get(feed.id)).toBeUndefined();
    expect(getDatabase().sqlite.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(job.id)).toBeUndefined();
    expect(listLocalFederatedSourceTombstones().some((item) =>
      item.sourceKey === clusterSourceKey('custom_feed', feedUrl)
    )).toBe(true);
  });

  it('inherits workspace source defaults and supports custom per-feed overrides', async () => {
    const defaults = getSourceAccessDefaults();
    const feed = addCustomFeed({
      displayName: 'Permission Defaults Feed',
      feedUrl: 'https://feeds.example.net/permissions.xml',
      feedFormat: 'rss',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    expect(feed.permissions.every((item) => item.usesDefault && item.allowed)).toBe(true);

    saveSourceAccessDefaults({ ...defaults, 'jobs.fetch_details': false });
    const inherited = listCustomFeeds().find((item) => item.id === feed.id)!;
    expect(inherited.permissions.find((item) => item.capability === 'jobs.fetch_details')).toMatchObject({
      usesDefault: true,
      allowed: false
    });

    const permissions = inherited.permissions.map((item) => item.capability === 'jobs.discover'
      ? { ...item, usesDefault: false, allowed: true }
      : item);
    const saved = saveCustomFeedPermissions(feed.id, permissions);
    expect(saved.permissions.find((item) => item.capability === 'jobs.discover')).toMatchObject({
      usesDefault: false,
      allowed: true
    });
    expect(saved.permissions.find((item) => item.capability === 'jobs.fetch_details')).toMatchObject({
      usesDefault: true,
      allowed: false
    });

    getDatabase().sqlite.prepare('UPDATE custom_feeds SET enabled = 1 WHERE id = ?').run(feed.id);
    await expect(fetchCustomFeedJobs(feed)).rejects.toThrow(/jobs.fetch_details/);
    saveSourceAccessDefaults(defaults);
  });

  it('requires explicit access confirmation and public HTTPS URLs', () => {
    expect(() => addCustomFeed({
      displayName: 'Unconfirmed Feed',
      feedUrl: 'https://feeds.example.net/jobs.xml',
      feedFormat: 'rss',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: false
    })).toThrow(/confirm/i);

    expect(() => addCustomFeed({
      displayName: 'Insecure Feed',
      feedUrl: 'http://feeds.example.net/jobs.xml',
      feedFormat: 'rss',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    })).toThrow(/public HTTPS/i);
  });

  it('rejects enabling a feed after removing its access confirmation', () => {
    const feed = addCustomFeed({
      displayName: 'Confirmed Feed',
      feedUrl: 'https://feeds.example.net/another.xml',
      feedFormat: 'rss',
      permissionBasis: 'written_authorization',
      termsUrl: 'https://feeds.example.net/permission',
      accessConfirmed: true
    });
    getDatabase().sqlite.prepare('UPDATE custom_feeds SET access_confirmed = 0 WHERE id = ?').run(feed.id);
    expect(() => updateCustomFeed(feed.id, { enabled: true })).toThrow(/confirm/i);
  });

  it('backfills existing custom feed check results during schema migration', () => {
    const successful = addCustomFeed({
      displayName: 'Legacy successful feed',
      feedUrl: 'https://feeds.example.net/legacy-success.xml',
      feedFormat: 'auto',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    const failed = addCustomFeed({
      displayName: 'Legacy failed feed',
      feedUrl: 'https://feeds.example.net/legacy-failure.xml',
      feedFormat: 'auto',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    const client = getDatabase().sqlite;
    client.prepare(
      'UPDATE custom_feeds SET last_checked_at = ?, last_job_count = ?, last_error = ? WHERE id = ?'
    ).run('2026-11-30T10:00:00.000Z', 13, null, successful.id);
    client.prepare(
      'UPDATE custom_feeds SET last_checked_at = ?, last_job_count = ?, last_error = ? WHERE id = ?'
    ).run('2026-11-30T11:00:00.000Z', 0, 'Legacy feed unavailable', failed.id);

    client.exec('DROP TABLE custom_feed_health_events');
    const migration = readFileSync(
      join(process.cwd(), 'drizzle/0141_custom_feed_health_history.sql'),
      'utf8'
    );
    client.exec(migration);

    expect(listCustomFeedHealthHistory(successful.id).events).toMatchObject([{
      status: 'success',
      checkedAt: '2026-11-30T10:00:00.000Z',
      durationMs: 0,
      jobCount: 13,
      errorMessage: null
    }]);
    expect(listCustomFeedHealthHistory(failed.id).events).toMatchObject([{
      status: 'failure',
      checkedAt: '2026-11-30T11:00:00.000Z',
      jobCount: 0,
      errorMessage: 'Legacy feed unavailable'
    }]);
    const retained = client.prepare(
      'SELECT COUNT(*) AS count FROM custom_feed_health_events'
    ).get() as { count: number };
    expect(retained.count).toBeLessThanOrEqual(MAX_CUSTOM_FEED_HEALTH_EVENTS);
  });
});
