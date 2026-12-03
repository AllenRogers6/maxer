// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { randomUUID } from 'node:crypto';
import { EMPLOYER_BOARD_DIRECTORY } from '../employer-board-directory.js';
import { fetchSourceJobs } from './source-adapters.js';
import { getDatabase } from './db/index.js';
import { verifyDiscoveredEmployerPage } from './public-pages.js';
import type { SourceConfig, SourceKind } from './sources.js';

const REFRESHABLE_KINDS = new Set<SourceKind>([
  'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'breezy', 'recruitee', 'teamtailor',
  'workday', 'workable', 'personio', 'bamboohr', 'jazzhr', 'rippling', 'paylocity',
  'ukg', 'oracle_recruiting', 'successfactors', 'icims', 'neogov', 'public_page'
]);
const PUBLIC_POSTING_API_KINDS = new Set<SourceKind>([
  'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workday', 'workable'
]);
const REFRESH_INTERVAL_DAYS = 30;
const VERIFICATION_LEASE_MS = 10 * 60 * 1000;
let refreshing = false;

export interface EmployerBoardRefreshResult {
  checked: number;
  live: number;
  empty: number;
  failed: number;
}

interface RefreshCandidate {
  directoryId: string;
  name: string;
  kind: SourceKind;
  identifier: string;
  sourceId?: string;
  discoveryDomain?: string;
  sampleUrl?: string;
}

export async function refreshEmployerBoardDirectory(
  limit = 12,
  fetchJobs: typeof fetchSourceJobs = fetchSourceJobs,
  verifyPage: typeof verifyDiscoveredEmployerPage = verifyDiscoveredEmployerPage
): Promise<EmployerBoardRefreshResult> {
  if (refreshing) return { checked: 0, live: 0, empty: 0, failed: 0 };
  refreshing = true;
  const result: EmployerBoardRefreshResult = { checked: 0, live: 0, empty: 0, failed: 0 };
  const client = getDatabase().sqlite;
  const workerId = randomUUID();
  const now = new Date();
  const cutoff = new Date(now.getTime() - REFRESH_INTERVAL_DAYS * 86400000).toISOString();
  const retryCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const rows = client.prepare(
    'SELECT directory_id FROM employer_board_verifications WHERE last_verified_at >= ? OR last_attempted_at >= ?'
  ).all(cutoff, retryCutoff) as Array<{ directory_id: string }>;
  const recentlyVerified = new Set(rows.map((row) => row.directory_id));

  const staticCandidates: RefreshCandidate[] = EMPLOYER_BOARD_DIRECTORY
    .filter((entry) => REFRESHABLE_KINDS.has(entry.kind as SourceKind) && !recentlyVerified.has(entry.id))
    .map((entry) => ({
      directoryId: entry.id, name: entry.name, kind: entry.kind as SourceKind, identifier: entry.identifier
    }));

  const discoveredRows = client.prepare(`
    SELECT d.domain, d.sample_url AS sampleUrl, d.display_name AS displayName,
      d.resolved_kind AS resolvedKind, d.resolved_identifier AS resolvedIdentifier,
      d.canonical_careers_url AS canonicalCareersUrl
    FROM employer_board_discoveries d
    LEFT JOIN employer_board_verifications v ON v.directory_id = 'wdc:' || d.domain
    WHERE v.directory_id IS NULL OR (COALESCE(v.last_verified_at, '') < ? AND COALESCE(v.last_attempted_at, '') < ?)
    ORDER BY COALESCE(d.display_name, d.domain), d.domain LIMIT 2000
  `).all(cutoff, retryCutoff) as Array<{
    domain: string;
    sampleUrl: string;
    displayName: string | null;
    resolvedKind: string | null;
    resolvedIdentifier: string | null;
    canonicalCareersUrl: string | null;
  }>;
  const discoveredCandidates: RefreshCandidate[] = discoveredRows
    .filter((row) => !recentlyVerified.has('wdc:' + row.domain))
    .map((row) => {
      const kind = row.resolvedKind && row.resolvedKind !== 'career_page'
        ? row.resolvedKind as SourceKind : 'public_page';
      return {
        directoryId: 'wdc:' + row.domain,
        name: row.displayName ?? row.domain,
        kind,
        identifier: row.resolvedIdentifier ?? row.canonicalCareersUrl ?? row.sampleUrl,
        discoveryDomain: row.domain,
        sampleUrl: row.sampleUrl
      };
    });

  const enterpriseCandidates = client.prepare(
    'SELECT COALESCE(\'wdc:\' || d.domain, \'source:\' || s.id) AS directoryId, ' +
    's.id AS sourceId, s.display_name AS name, s.kind, s.identifier ' +
    'FROM source_configurations s ' +
    'JOIN source_access_policies p ON p.source_configuration_id = s.id ' +
    'LEFT JOIN employer_board_discoveries d ON d.resolved_identifier = s.identifier AND d.resolved_kind = s.kind ' +
    'WHERE s.enabled = 1 ' +
    'AND s.kind IN (\'bamboohr\',\'jazzhr\',\'rippling\',\'paylocity\',\'ukg\',\'oracle_recruiting\',\'successfactors\',\'icims\',\'neogov\',\'public_page\') ' +
    'AND p.status = \'approved\' AND (p.approval_expires_at IS NULL OR p.approval_expires_at > ?) ' +
    'AND (SELECT COUNT(*) FROM source_access_capabilities c WHERE c.policy_id = p.id ' +
    'AND c.capability IN (\'jobs.discover\',\'jobs.fetch_details\',\'jobs.store\',\'jobs.display\') ' +
    'AND c.allowed = 1 AND c.permission_basis IS NOT NULL ' +
    'AND COALESCE(c.evidence_url, p.evidence_url, p.terms_url) IS NOT NULL) = 4'
  ).all(now.toISOString()) as Array<{
    directoryId: string; sourceId: string; name: string; kind: SourceKind; identifier: string;
  }>;
  const representedBoards = new Set([
    ...staticCandidates,
    ...discoveredCandidates
  ].map((entry) => entry.kind + ':' + entry.identifier.toLocaleLowerCase()));
  const configuredPublicRows = client.prepare(
    'SELECT id AS sourceId, display_name AS name, kind, identifier FROM source_configurations ' +
    'WHERE enabled = 1 AND kind IN (\'greenhouse\',\'lever\',\'ashby\',\'smartrecruiters\',\'breezy\',\'recruitee\',\'teamtailor\',\'workable\',\'personio\')'
  ).all() as Array<{ sourceId: string; name: string; kind: SourceKind; identifier: string }>;
  const configuredPublicCandidates: RefreshCandidate[] = configuredPublicRows
    .filter((entry) => !representedBoards.has(entry.kind + ':' + entry.identifier.toLocaleLowerCase()))
    .map((entry) => ({
      directoryId: 'source:' + entry.sourceId,
      sourceId: entry.sourceId,
      name: entry.name,
      kind: entry.kind,
      identifier: entry.identifier
    }));

  const deduplicatedCandidates = new Map<string, RefreshCandidate>();
  for (const entry of [...enterpriseCandidates, ...discoveredCandidates, ...configuredPublicCandidates, ...staticCandidates]) {
    if (!recentlyVerified.has(entry.directoryId) && !deduplicatedCandidates.has(entry.directoryId)) {
      deduplicatedCandidates.set(entry.directoryId, entry);
    }
  }
  const candidates = [...deduplicatedCandidates.values()]
    .toSorted((left, right) => Number(Boolean(right.sourceId)) - Number(Boolean(left.sourceId))
      || Number(Boolean(right.discoveryDomain)) - Number(Boolean(left.discoveryDomain))
      || left.name.localeCompare(right.name) || left.directoryId.localeCompare(right.directoryId))
    .slice(0, Math.max(1, Math.min(20, Math.floor(limit))));

  const claimLease = client.prepare(
    'INSERT INTO employer_board_verification_leases (directory_id, lease_owner, acquired_at, expires_at) ' +
    'VALUES (?, ?, ?, ?) ON CONFLICT(directory_id) DO UPDATE SET ' +
    'lease_owner = excluded.lease_owner, acquired_at = excluded.acquired_at, expires_at = excluded.expires_at ' +
    'WHERE employer_board_verification_leases.expires_at <= ?'
  );
  const releaseLease = client.prepare(
    'DELETE FROM employer_board_verification_leases WHERE directory_id = ? AND lease_owner = ?'
  );
  const upsertSuccess = client.prepare(
    'INSERT INTO employer_board_verifications ' +
    '(directory_id, provider, identifier, status, open_jobs, last_attempted_at, last_verified_at, last_error, updated_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?) ' +
    'ON CONFLICT(directory_id) DO UPDATE SET provider = excluded.provider, identifier = excluded.identifier, ' +
    'status = excluded.status, open_jobs = excluded.open_jobs, last_attempted_at = excluded.last_attempted_at, ' +
    'last_verified_at = excluded.last_verified_at, last_error = NULL, updated_at = excluded.updated_at'
  );
  const upsertFailure = client.prepare(
    'INSERT INTO employer_board_verifications ' +
    '(directory_id, provider, identifier, status, open_jobs, last_attempted_at, last_error, updated_at) ' +
    'VALUES (?, ?, ?, \'unreachable\', NULL, ?, ?, ?) ' +
    'ON CONFLICT(directory_id) DO UPDATE SET provider = excluded.provider, identifier = excluded.identifier, ' +
    'status = excluded.status, last_attempted_at = excluded.last_attempted_at, last_error = excluded.last_error, ' +
    'updated_at = excluded.updated_at'
  );

  try {
    for (const entry of candidates) {
      const attemptedAt = new Date().toISOString();
      const expiresAt = new Date(Date.now() + VERIFICATION_LEASE_MS).toISOString();
      const lease = claimLease.run(entry.directoryId, workerId, attemptedAt, expiresAt, attemptedAt);
      if (lease.changes !== 1) continue;
      try {
        if (entry.discoveryDomain && entry.sampleUrl) {
          const page = await verifyPage(entry.sampleUrl, entry.discoveryDomain);
          const kind: SourceKind | 'career_page' = page.detectedBoard?.kind ?? 'career_page';
          const identifier = page.detectedBoard?.identifier ?? page.canonicalCareersUrl ?? entry.sampleUrl;
          let openJobs = page.openJobs;
          if (page.detectedBoard && PUBLIC_POSTING_API_KINDS.has(page.detectedBoard.kind)) {
            try {
              const jobs = await fetchJobs({
                id: 'discovery-verification:' + entry.discoveryDomain,
                kind: page.detectedBoard.kind,
                displayName: page.companyName,
                identifier: page.detectedBoard.identifier,
                enabled: false
              }, { searchQuery: '', targetTitles: [], locationLabel: '' });
              openJobs = jobs.length;
            } catch {
              // A reachable career page remains verified when its optional posting API is unavailable.
            }
          }
          const verifiedAt = new Date().toISOString();
          const status = openJobs === 0 ? 'empty' : 'live';
          client.prepare(
            'UPDATE employer_board_discoveries SET display_name = ?, ' +
            'canonical_careers_url = COALESCE(?, canonical_careers_url), name_source = ?, ' +
            'resolved_kind = ?, resolved_identifier = ?, resolution_status = ?, ' +
            'last_resolved_at = ?, last_seen_at = ? WHERE domain = ?'
          ).run(page.companyName, page.canonicalCareersUrl, page.nameSource, kind, identifier,
            page.detectedBoard ? 'provider_detected' : 'verified_career_page', verifiedAt, verifiedAt, entry.discoveryDomain);
          upsertSuccess.run(entry.directoryId, kind, identifier, status, openJobs, attemptedAt, verifiedAt, verifiedAt);
          result.checked++;
          if (status === 'live') result.live++;
          else result.empty++;
          continue;
        }

        const config: SourceConfig = {
          id: entry.sourceId ?? 'directory-refresh:' + entry.directoryId,
          kind: entry.kind,
          displayName: entry.name,
          identifier: entry.identifier,
          enabled: Boolean(entry.sourceId)
        };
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
      } finally {
        releaseLease.run(entry.directoryId, workerId);
      }
    }
  } finally {
    refreshing = false;
  }
  return result;
}
