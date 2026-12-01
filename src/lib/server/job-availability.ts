import { getDatabase } from './db/index.js';
import { verifyPublicJobUrlAvailability } from './public-pages.js';
import { isLikelyStale } from './discovery-intelligence.js';

const SHARD_COUNT = Math.max(1, Math.min(256, Number.parseInt(process.env.MAXER_QUEUE_SHARD_COUNT ?? '1', 10) || 1));
const SHARD_INDEX = Math.max(0, Math.min(SHARD_COUNT - 1, Number.parseInt(process.env.MAXER_QUEUE_SHARD_INDEX ?? '0', 10) || 0));

function shardFor(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % SHARD_COUNT;
}

export interface JobAvailabilityCheckSummary {
  checked: number;
  active: number;
  closed: number;
  unknown: number;
}

export async function runJobAvailabilityChecks(limit = 8): Promise<JobAvailabilityCheckSummary> {
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  const candidates = client.prepare(`
    SELECT j.id AS jobPostingId, j.manual_url AS manualUrl,
      COALESCE(app.browser_application_url, j.manual_url,
        (SELECT r.apply_url FROM job_source_records r WHERE r.job_posting_id = j.id AND r.apply_url IS NOT NULL
          ORDER BY r.retrieved_at DESC LIMIT 1),
        (SELECT r.source_url FROM job_source_records r WHERE r.job_posting_id = j.id AND r.source_url IS NOT NULL
          ORDER BY r.retrieved_at DESC LIMIT 1),
        (SELECT r.apply_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id AND r.apply_url IS NOT NULL
          ORDER BY r.retrieved_at DESC LIMIT 1),
        (SELECT r.source_url FROM custom_feed_job_records r WHERE r.job_posting_id = j.id AND r.source_url IS NOT NULL
          ORDER BY r.retrieved_at DESC LIMIT 1)
      ) AS url,
      j.valid_through AS validThrough, j.posted_at AS postedAt,
      j.first_seen_at AS firstSeenAt, j.repost_count AS repostCount,
      d.state AS disposition,
      COALESCE(a.failure_streak, 0) AS failureStreak
    FROM job_postings j
    LEFT JOIN job_posting_availability a ON a.job_posting_id = j.id
    LEFT JOIN applications app ON app.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    WHERE j.status != 'closed'
      AND (a.next_check_at IS NULL OR a.next_check_at <= ?)
    ORDER BY CASE WHEN app.status IN ('applied','assessment','interview_requested','interview_scheduled','offer')
      OR d.state IN ('saved','applied') THEN 0 ELSE 1 END,
      COALESCE(a.next_check_at, j.first_seen_at), j.last_seen_at DESC
    LIMIT ?
  `).all(now, Math.max(50, Math.min(2000, limit * SHARD_COUNT * 4))) as Array<{
    jobPostingId: string;
    url: string | null;
    validThrough: string | null;
    postedAt: string | null;
    firstSeenAt: string;
    repostCount: number;
    disposition: string | null;
    failureStreak: number;
  }>;
  const selected = candidates.filter((item) => item.url && shardFor(item.jobPostingId) === SHARD_INDEX)
    .slice(0, Math.max(1, Math.min(100, limit)));
  for (const item of candidates) {
    const expired = item.validThrough !== null && Number.isFinite(Date.parse(item.validThrough)) &&
      Date.parse(item.validThrough) < Date.now();
    const likelyStale = isLikelyStale(item);
    if (expired || likelyStale) {
      client.prepare('UPDATE job_postings SET status = CASE WHEN ? = 1 THEN \'closed\' ELSE status END, likely_stale = ?, last_verified_at = CASE WHEN ? = 1 THEN ? ELSE last_verified_at END WHERE id = ?')
        .run(expired ? 1 : 0, likelyStale ? 1 : 0, expired ? 1 : 0, now, item.jobPostingId);
    }
  }
  const summary: JobAvailabilityCheckSummary = { checked: 0, active: 0, closed: 0, unknown: 0 };
  const upsert = client.prepare(`
    INSERT INTO job_posting_availability (
      job_posting_id, url, status, http_status, failure_streak, last_checked_at, next_check_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_posting_id) DO UPDATE SET
      url = excluded.url, status = excluded.status, http_status = excluded.http_status,
      failure_streak = excluded.failure_streak, last_checked_at = excluded.last_checked_at,
      next_check_at = excluded.next_check_at, updated_at = excluded.updated_at
  `);
  for (let offset = 0; offset < selected.length; offset += 3) {
    const batch = selected.slice(offset, offset + 3);
    const results = await Promise.all(batch.map(async (item) => ({
      item,
      result: item.validThrough && Number.isFinite(Date.parse(item.validThrough)) && Date.parse(item.validThrough) < Date.now()
        ? { status: 'closed' as const, httpStatus: null }
        : item.url
          ? await verifyPublicJobUrlAvailability(item.url)
          : { status: 'unknown' as const, httpStatus: null }
    })));
    for (const { item, result } of results) {
      const checkedAt = new Date().toISOString();
      const failureStreak = result.status === 'unknown' ? item.failureStreak + 1 : 0;
      const delay = result.status === 'active' ? 7 * 86400000
        : result.status === 'closed' ? 30 * 86400000
          : Math.min(14, 1 + failureStreak) * 86400000;
      const nextCheckAt = new Date(Date.now() + delay).toISOString();
      client.transaction(() => {
        upsert.run(item.jobPostingId, item.url, result.status, result.httpStatus, failureStreak, checkedAt, nextCheckAt, checkedAt);
        if (result.status === 'active') {
          client.prepare("UPDATE job_postings SET status = 'active', last_verified_at = ? WHERE id = ?").run(checkedAt, item.jobPostingId);
        } else if (result.status === 'closed') {
          client.prepare("UPDATE job_postings SET status = 'closed', last_verified_at = ? WHERE id = ?").run(checkedAt, item.jobPostingId);
        }
      })();
      summary.checked++;
      summary[result.status]++;
    }
  }
  return summary;
}
