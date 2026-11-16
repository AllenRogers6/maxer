import { EMPLOYER_BOARD_DIRECTORY } from '../employer-board-directory.js';
import { fetchSourceJobs } from './source-adapters.js';
import { getDatabase } from './db/index.js';
import type { SourceConfig, SourceKind } from './sources.js';

const REFRESHABLE_KINDS = new Set<SourceKind>([
  'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'breezy', 'recruitee', 'teamtailor',
  'workday', 'workable', 'personio', 'bamboohr', 'jazzhr', 'rippling', 'paylocity',
  'ukg', 'oracle_recruiting', 'successfactors', 'icims', 'neogov', 'public_page'
]);
const REFRESH_INTERVAL_DAYS = 30;
let refreshing = false;

export interface EmployerBoardRefreshResult {
  checked: number;
  live: number;
  empty: number;
  failed: number;
}

export async function refreshEmployerBoardDirectory(limit = 12, fetchJobs: typeof fetchSourceJobs = fetchSourceJobs): Promise<EmployerBoardRefreshResult> {
  if (refreshing) return { checked: 0, live: 0, empty: 0, failed: 0 };
  refreshing = true;
  const result: EmployerBoardRefreshResult = { checked: 0, live: 0, empty: 0, failed: 0 };
  const client = getDatabase().sqlite;
  const now = new Date();
  const cutoff = new Date(now.getTime() - REFRESH_INTERVAL_DAYS * 86400000).toISOString();
  const retryCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const rows = client.prepare(
    "SELECT directory_id FROM employer_board_verifications WHERE last_verified_at >= ? OR last_attempted_at >= ?"
  ).all(cutoff, retryCutoff) as Array<{ directory_id: string }>;
  const recentlyVerified = new Set(rows.map((row) => row.directory_id));
  type RefreshCandidate = { directoryId: string; name: string; kind: SourceKind; identifier: string; sourceId?: string };
  const staticCandidates: RefreshCandidate[] = EMPLOYER_BOARD_DIRECTORY
    .filter((entry) => REFRESHABLE_KINDS.has(entry.kind as SourceKind) && !recentlyVerified.has(entry.id))
    .map((entry) => ({ directoryId: entry.id, name: entry.name, kind: entry.kind as SourceKind, identifier: entry.identifier }));
  const enterpriseCandidates = client.prepare(`
    SELECT COALESCE('wdc:' || d.domain, 'source:' || s.id) AS directoryId,
      s.id AS sourceId, s.display_name AS name, s.kind, s.identifier
    FROM source_configurations s
    JOIN source_access_policies p ON p.source_configuration_id = s.id
    LEFT JOIN employer_board_discoveries d
      ON d.resolved_identifier = s.identifier AND d.resolved_kind = s.kind
    WHERE s.enabled = 1
      AND s.kind IN ('bamboohr','jazzhr','rippling','paylocity','ukg','oracle_recruiting','successfactors','icims','neogov','public_page')
      AND p.status = 'approved'
      AND (p.approval_expires_at IS NULL OR p.approval_expires_at > ?)
      AND (SELECT COUNT(*) FROM source_access_capabilities c
        WHERE c.policy_id = p.id
          AND c.capability IN ('jobs.discover','jobs.fetch_details','jobs.store','jobs.display')
          AND c.allowed = 1
          AND c.permission_basis IS NOT NULL
          AND COALESCE(c.evidence_url, p.evidence_url, p.terms_url) IS NOT NULL) = 4
  `).all(now.toISOString()) as Array<{ directoryId: string; sourceId: string; name: string; kind: SourceKind; identifier: string }>;
  const candidates = [...enterpriseCandidates, ...staticCandidates]
    .filter((entry) => !recentlyVerified.has(entry.directoryId))
    .sort((left, right) => Number(Boolean(right.sourceId)) - Number(Boolean(left.sourceId))
      || left.name.localeCompare(right.name) || left.directoryId.localeCompare(right.directoryId))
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
      status = excluded.status,
      last_attempted_at = excluded.last_attempted_at,
      last_error = excluded.last_error, updated_at = excluded.updated_at
  `);

  try {
    for (const entry of candidates) {
      const attemptedAt = new Date().toISOString();
      const config: SourceConfig = {
        id: entry.sourceId ?? 'directory-refresh:' + entry.directoryId,
        kind: entry.kind,
        displayName: entry.name,
        identifier: entry.identifier,
        enabled: Boolean(entry.sourceId)
      };
      try {
        const jobs = await fetchJobs(config, {
          searchQuery: '',
          targetTitles: [],
          locationLabel: ''
        });
        const status = jobs.length > 0 ? 'live' : 'empty';
        const verifiedAt = new Date().toISOString();
        upsertSuccess.run(entry.directoryId, entry.kind, entry.identifier, status, jobs.length, attemptedAt, verifiedAt, verifiedAt);
        result.checked++;
        if (status === 'live') result.live++;
        else result.empty++;
      } catch (error) {
        const message = (error instanceof Error ? error.message : 'Provider verification failed.').slice(0, 300);
        upsertFailure.run(entry.directoryId, entry.kind, entry.identifier, attemptedAt, message, new Date().toISOString());
        result.checked++;
        result.failed++;
      }
    }
  } finally {
    refreshing = false;
  }
  return result;
}
