// oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
import { getHealthyClusterPeers, isClusterManaged, makeClusterAuthHeaders, refreshClusterMembership } from './cluster.js';
import { fetchClusterPeer, readClusterPeerResponseText } from './cluster-peer-fetch.js';
import { classifyStoredJobs } from './categories.js';
import { invalidateRecommendationCache, listJobs, listLocalJobsForFederation, saveFederatedJobMirror, type FederatedJobPayload, type JobListItem, type JobSearchFilters } from './jobs.js';
import {
  applyFederatedJobTombstone,
  applyFederatedSourceTombstone,
  listLocalFederatedJobTombstones,
  listLocalFederatedSourceTombstones,
  type FederatedJobTombstone,
  type FederatedSourceTombstone
} from './federated-job-tombstones.js';

const PEER_JOB_LIMIT = 100;
const RESPONSE_LIMIT_BYTES = 8 * 1024 * 1024;
const PEER_SYNC_INTERVAL_MS = 30000;

let lastPeerSyncAt = 0;
let lastPeerSyncKey = '';
let peerSyncPromise: Promise<void> | null = null;

function isOptionalText(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function isFederatedJobPayload(value: unknown): value is FederatedJobPayload {
  if (!value || typeof value !== 'object') return false;
  const job = value as Partial<FederatedJobPayload>;
  return typeof job.id === 'string'
    && job.id.length > 0
    && job.id.length <= 128
    && typeof job.title === 'string'
    && job.title.trim().length > 0
    && job.title.length <= 250
    && typeof job.employerName === 'string'
    && job.employerName.trim().length > 0
    && job.employerName.length <= 200
    && isOptionalText(job.locationText)
    && isOptionalText(job.employmentType)
    && isOptionalText(job.workArrangement)
    && (job.payMinCents === null || Number.isSafeInteger(job.payMinCents))
    && (job.payMaxCents === null || Number.isSafeInteger(job.payMaxCents))
    && isOptionalText(job.payPeriod)
    && isOptionalText(job.currency)
    && isOptionalText(job.descriptionText)
    && isOptionalText(job.manualUrl)
    && isOptionalText(job.postedAt)
    && ['active', 'stale', 'closed', 'unknown'].includes(job.status ?? '')
    && typeof job.firstSeenAt === 'string'
    && typeof job.lastSeenAt === 'string'
    && isOptionalText(job.lastVerifiedAt)
    && isOptionalText(job.sourceUrl)
    && isOptionalText(job.applyUrl)
    && (job.sourceNames === null || typeof job.sourceNames === 'string')
    && (job.isGovernment === undefined || typeof job.isGovernment === 'boolean')
    && (job.sourceKeys === undefined || Array.isArray(job.sourceKeys) && job.sourceKeys.length <= 100 && job.sourceKeys.every((key) => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)));
}

interface FederatedPeerPayload {
  jobs: FederatedJobPayload[];
  tombstones: FederatedJobTombstone[];
  sourceTombstones: FederatedSourceTombstone[];
}

function hasValidFederatedTombstoneWindow(removedAtValue: string, expiresAtValue: string): boolean {
  const removedAt = Date.parse(removedAtValue);
  const expiresAt = Date.parse(expiresAtValue);
  const now = Date.now();
  return Number.isFinite(removedAt) && Number.isFinite(expiresAt) &&
    removedAt <= now + 5 * 60 * 1000 &&
    expiresAt > removedAt && expiresAt > now &&
    expiresAt <= removedAt + 30 * 24 * 60 * 60 * 1000 + 5 * 60 * 1000;
}

export function isFederatedJobTombstone(value: unknown, expectedOriginNodeId: string): value is FederatedJobTombstone {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Partial<FederatedJobTombstone>;
  if (Object.keys(value).some((key) => !['originNodeId', 'remoteJobId', 'removedAt', 'expiresAt'].includes(key))) return false;
  if (item.originNodeId !== expectedOriginNodeId ||
      typeof item.remoteJobId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(item.remoteJobId) ||
      typeof item.removedAt !== 'string' || typeof item.expiresAt !== 'string') return false;
  return hasValidFederatedTombstoneWindow(item.removedAt, item.expiresAt);
}

export function isFederatedSourceTombstone(value: unknown, expectedOriginNodeId: string): value is FederatedSourceTombstone {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Partial<FederatedSourceTombstone>;
  if (Object.keys(value).some((key) => !['originNodeId', 'sourceKey', 'removedAt', 'expiresAt'].includes(key))) return false;
  if (item.originNodeId !== expectedOriginNodeId || typeof item.sourceKey !== 'string' ||
      !/^[a-f0-9]{64}$/.test(item.sourceKey) || typeof item.removedAt !== 'string' ||
      typeof item.expiresAt !== 'string') return false;
  return hasValidFederatedTombstoneWindow(item.removedAt, item.expiresAt);
}

async function fetchPeerJobs(nodeId: string, nodeUrl: string, filters: Partial<JobSearchFilters>): Promise<FederatedPeerPayload> {
  const body = JSON.stringify({
    limit: PEER_JOB_LIMIT,
    filters: {
      query: filters.query ?? '',
      location: filters.location ?? '',
      employmentType: filters.employmentType ?? '',
      workArrangement: filters.workArrangement ?? '',
      postedWithinDays: filters.postedWithinDays ?? null,
      hasDescription: filters.hasDescription === true
    }
  });
  const endpoint = new URL('/api/cluster/jobs', nodeUrl);
  const response = await fetchClusterPeer(endpoint, {
    method: 'POST',
    headers: makeClusterAuthHeaders(body, endpoint),
    body,
    signal: AbortSignal.timeout(3000)
  });
  if (!response.ok) throw new Error('Peer returned HTTP ' + response.status + '.');
  const text = await readClusterPeerResponseText(response, RESPONSE_LIMIT_BYTES);
  const payload = JSON.parse(text) as { jobs?: unknown; tombstones?: unknown; sourceTombstones?: unknown };
  const jobs = Array.isArray(payload.jobs) ? payload.jobs.filter(isFederatedJobPayload).slice(0, PEER_JOB_LIMIT) : [];
  const tombstones = Array.isArray(payload.tombstones)
    ? payload.tombstones.filter((item) => isFederatedJobTombstone(item, nodeId)).slice(0, 5000)
    : [];
  const sourceTombstones = Array.isArray(payload.sourceTombstones)
    ? payload.sourceTombstones.filter((item) => isFederatedSourceTombstone(item, nodeId)).slice(0, 5000)
    : [];
  return { jobs, tombstones, sourceTombstones };
}

async function syncPeerJobs(filters: Partial<JobSearchFilters>): Promise<void> {
  if (!isClusterManaged()) return;
  await refreshClusterMembership();
  const peers = getHealthyClusterPeers().slice(0, 256);
  const results: Array<PromiseSettledResult<{ nodeId: string; payload: FederatedPeerPayload }>> = [];
  for (let index = 0; index < peers.length; index += 8) {
    const batch = peers.slice(index, index + 8);
    results.push(...await Promise.allSettled(batch.map(async (peer) => ({
      nodeId: peer.nodeId,
      payload: await fetchPeerJobs(peer.nodeId, peer.nodeUrl, filters)
    }))));
  }
  let imported = 0;
  let removed = 0;
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const job of result.value.payload.jobs) {
      if (saveFederatedJobMirror(job, result.value.nodeId)) imported++;
    }
    for (const tombstone of result.value.payload.tombstones) {
      if (applyFederatedJobTombstone(result.value.nodeId, tombstone.remoteJobId)) removed++;
    }
    for (const tombstone of result.value.payload.sourceTombstones) {
      if (applyFederatedSourceTombstone(tombstone)) removed++;
    }
  }
  if (removed > 0) invalidateRecommendationCache();
  if (imported > 0) classifyStoredJobs(Math.min(5000, imported));
  lastPeerSyncAt = Date.now();
  lastPeerSyncKey = JSON.stringify(filters);
}

export async function syncFederatedJobs(filters: Partial<JobSearchFilters> = {}): Promise<void> {
  if (!isClusterManaged()) return;
  if (peerSyncPromise) await peerSyncPromise;
  const key = JSON.stringify(filters);
  if (key !== lastPeerSyncKey || Date.now() - lastPeerSyncAt >= PEER_SYNC_INTERVAL_MS) {
    const task = syncPeerJobs(filters);
    peerSyncPromise = task;
    try {
      await task;
    } finally {
      if (peerSyncPromise === task) peerSyncPromise = null;
    }
  }
}

export async function listFederatedJobs(limit = 50): Promise<JobListItem[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  await syncFederatedJobs();
  return listJobs(safeLimit);
}

export function getLocalFederatedJobs(filters: Partial<JobSearchFilters> = {}, limit = PEER_JOB_LIMIT): FederatedJobPayload[] {
  return listLocalJobsForFederation(filters, limit);
}

export function getLocalFederatedJobTombstones(limit = 5000): FederatedJobTombstone[] {
  return listLocalFederatedJobTombstones(limit);
}

export function getLocalFederatedSourceTombstones(limit = 5000): FederatedSourceTombstone[] {
  return listLocalFederatedSourceTombstones(limit);
}
