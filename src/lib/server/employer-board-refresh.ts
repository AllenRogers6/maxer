import { EMPLOYER_BOARD_DIRECTORY } from '../employer-board-directory.js';
import { fetchSourceJobs } from './source-adapters.js';
import { getDatabase } from './db/index.js';
import type { SourceConfig, SourceKind } from './sources.js';

const REFRESHABLE_KINDS = new Set<SourceKind>([
  'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'breezy', 'recruitee', 'teamtailor',
  'workday', 'workable', 'personio'
]);
const REFRESH_INTERVAL_DAYS = 30;
let refreshing = false;

export interface EmployerBoardRefreshResult {
  checked: number;
  live: number;
  empty: number;
  failed: number;
}

export async function refreshEmployerBoardDirectory(limit = 12): Promise<EmployerBoardRefreshResult> {
  if (refreshing) return { checked: 0, live: 0, empty: 0, failed: 0 };
  refreshing = true;
  const result: EmployerBoardRefreshResult = { checked: 0, live: 0, empty: 0, failed: 0 };
  if (process.env.NODE_ENV === 'test') { refreshing = false; return result; }
  const client = getDatabase().sqlite;
  const now = new Date();
  const cutoff = new Date(now.getTime() - REFRESH_INTERVAL_DAYS * 86400000).toISOString();
  const retryCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const rows = client.prepare(
    "SELECT directory_id FROM employer_board_verifications WHERE last_verified_at >= ? OR (status = 'unreachable' AND last_attempted_at >= ?)"
  ).all(cutoff, retryCutoff) as Array<{ directory_id: string }>;
  const recentlyVerified = new Set(rows.map((row) => row.directory_id));
  const candidates = EMPLOYER_BOARD_DIRECTORY
    .filter((entry) => REFRESHABLE_KINDS.has(entry.kind as SourceKind) && !recentlyVerified.has(entry.id))
    .sort((left, right) => {
      const leftDate = left.lastVerifiedAt ? Date.parse(left.lastVerifiedAt) : 0;
      const rightDate = right.lastVerifiedAt ? Date.parse(right.lastVerifiedAt) : 0;
      return leftDate - rightDate || left.name.localeCompare(right.name);
    })
    .slice(0, Math.max(1, Math.min(20, Math.floor(limit))));

  const upsertSuccess = client.prepare(`
    INSERT INTO employer_board_verifications
      (directory_id, provider, identifier, status, open_jobs, last_attempted_at, last_verified_at, last_error, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)
    ON CONFLICT(directory_id) DO UPDATE SET
      provider = excluded.provider, identifier = excluded.identifier,
      status = excluded.status, open_jobs = excluded.open_jobs,
      last_attempted_at = excluded.last_attempted_at,
      last_verified_at = excluded.last_verified_at, last_error = NULL,
      updated_at = excluded.updated_at
  `);
  const upsertFailure = client.prepare(`
    INSERT INTO employer_board_verifications
      (directory_id, provider, identifier, status, open_jobs, last_attempted_at, last_error, updated_at)
    VALUES (?, ?, ?, 'unreachable', NULL, ?, ?, ?)
    ON CONFLICT(directory_id) DO UPDATE SET
      provider = excluded.provider, identifier = excluded.identifier,
      status = CASE WHEN employer_board_verifications.last_verified_at IS NULL THEN 'unreachable' ELSE employer_board_verifications.status END,
      last_attempted_at = excluded.last_attempted_at,
      last_error = excluded.last_error, updated_at = excluded.updated_at
  `);

  try {
    for (const entry of candidates) {
      const attemptedAt = new Date().toISOString();
      const config: SourceConfig = {
        id: 'directory-refresh:' + entry.id,
        kind: entry.kind as SourceKind,
        displayName: entry.name,
        identifier: entry.identifier,
        enabled: false
      };
      try {
        const jobs = await fetchSourceJobs(config, {
          searchQuery: '',
          targetTitles: [],
          locationLabel: ''
        });
        const status = jobs.length > 0 ? 'live' : 'empty';
        const verifiedAt = new Date().toISOString();
        upsertSuccess.run(entry.id, entry.kind, entry.identifier, status, jobs.length, attemptedAt, verifiedAt, verifiedAt);
        result.checked++;
        if (status === 'live') result.live++;
        else result.empty++;
      } catch (error) {
        const message = (error instanceof Error ? error.message : 'Provider verification failed.').slice(0, 300);
        upsertFailure.run(entry.id, entry.kind, entry.identifier, attemptedAt, message, new Date().toISOString());
        result.checked++;
        result.failed++;
      }
    }
  } finally {
    refreshing = false;
  }
  return result;
}
