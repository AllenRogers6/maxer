// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { fetchClusterPeer, readClusterPeerResponseText } from './cluster-peer-fetch.js';

const HEARTBEAT_INTERVAL_MS = 15000;
const NODE_TTL_MS = 75000;
const LEASE_TTL_MS = 90000;
const CLOCK_SKEW_MARGIN_MS = 10000;
const REQUEST_TIMEOUT_MS = 3000;
const SOURCE_KEY_PATTERN = /^[a-f0-9]{64}$/;
const NODE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

type ClusterRole = 'coordinator' | 'worker';

interface ClusterConfig {
  enabled: boolean;
  role: ClusterRole;
  nodeId: string;
  nodeUrl: string;
  coordinatorUrl: string | null;
  secret: string;
  capacity: number;
}

interface ClusterSourceAdvertisement {
  sourceKey: string;
  sourceKind: string;
}

interface ClusterHeartbeatPayload {
  nodeId: string;
  nodeUrl: string;
  capacity: number;
  sources: ClusterSourceAdvertisement[];
}

export interface ClusterNode {
  nodeId: string;
  nodeUrl: string;
  capacity: number;
  lastHeartbeatAt: string;
  healthStatus: 'active' | 'stale';
}

export interface ClusterSnapshot {
  nodes: ClusterNode[];
  sourceMembers: Record<string, string[]>;
  assignments: Record<string, { ownerNodeId: string; generation: number }>;
  refreshedAt: number;
}

export interface DistributedSourceLease {
  sourceKey: string;
  nodeId: string;
  workerId: string;
  token: string;
  generation: number;
  expiresAt: string;
}

type ClusterLeaseAction = 'claim' | 'heartbeat' | 'release';

interface ClusterLeaseRequest {
  action: ClusterLeaseAction;
  nodeId: string;
  workerId: string;
  sourceKey: string;
  token?: string;
  generation?: number;
}

let snapshot: ClusterSnapshot = { nodes: [], sourceMembers: {}, assignments: {}, refreshedAt: 0 };
let refreshPromise: Promise<boolean> | null = null;

function integerSetting(name: string, fallback: number, minimum: number, maximum: number): number {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isSafeInteger(value) ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

function isLoopback(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '::1' || host === '127.0.0.1' || host.startsWith('127.');
}

function safeBaseUrl(value: string | undefined, allowLocalHttp: boolean): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    const localHttp = allowLocalHttp && url.protocol === 'http:' && isLoopback(url.hostname);
    if (url.protocol !== 'https:' && !localHttp) return null;
    const defaultPort = url.protocol === 'https:' ? '443' : '80';
    if (url.port && url.port !== defaultPort) return null;
    if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function getClusterConfig(): ClusterConfig {
  const nodeId = process.env.MAXER_CLUSTER_NODE_ID?.trim() ?? '';
  const localHttpAllowed = process.env.NODE_ENV !== 'production';
  const nodeUrl = safeBaseUrl(process.env.MAXER_CLUSTER_NODE_URL, localHttpAllowed) ?? '';
  const coordinatorValue = process.env.MAXER_CLUSTER_COORDINATOR_URL;
  const roleValue = process.env.MAXER_CLUSTER_ROLE?.trim().toLowerCase();
  const role: ClusterRole = roleValue === 'worker' || roleValue === 'coordinator'
    ? roleValue
    : coordinatorValue?.trim() ? 'worker' : 'coordinator';
  const coordinatorUrl = role === 'worker' ? safeBaseUrl(coordinatorValue, localHttpAllowed) : null;
  const secret = process.env.MAXER_CLUSTER_SHARED_SECRET?.trim() ?? '';
  const capacity = integerSetting('MAXER_CLUSTER_NODE_CAPACITY', 1, 1, 100);
  const enabled = NODE_ID_PATTERN.test(nodeId)
    && Boolean(nodeUrl)
    && secret.length >= 32
    && (role === 'coordinator' || Boolean(coordinatorUrl));
  return { enabled, role, nodeId, nodeUrl, coordinatorUrl, secret, capacity };
}

export function isClusterManaged(): boolean {
  return getClusterConfig().enabled;
}

export function clusterSourceKey(kind: string, identifier: string): string {
  let normalized = identifier.trim().toLowerCase();
  try {
    const url = new URL(identifier);
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    url.searchParams.sort();
    normalized = url.toString().replace(/\/+$/, '');
  } catch {
    normalized = identifier.trim().toLowerCase().replace(/\s+/g, ' ');
  }
  return createHash('sha256').update(kind.trim().toLowerCase() + '\0' + normalized).digest('hex');
}

function localSourceAdvertisements(): ClusterSourceAdvertisement[] {
  const now = new Date().toISOString();
  const rows = getDatabase().sqlite.prepare(`
    SELECT source.kind, source.identifier
    FROM source_configurations source
    WHERE source.enabled = 1
      AND (
        source.kind IN ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','smartrecruiters','workable','personio','jobicy','remoteok','adzuna','usajobs','careeronestop','jooble','himalayas','remotive')
        OR EXISTS (
          SELECT 1 FROM source_access_policies policy
          WHERE policy.source_configuration_id = source.id
            AND policy.status = 'approved'
            AND (policy.approval_expires_at IS NULL OR policy.approval_expires_at > ?)
        )
      )
    ORDER BY source.kind, source.identifier
    LIMIT 20000
  `).all(now) as Array<{ kind: string; identifier: string }>;
  const unique = new Map<string, ClusterSourceAdvertisement>();
  for (const row of rows) {
    const sourceKey = clusterSourceKey(row.kind, row.identifier);
    unique.set(sourceKey, { sourceKey, sourceKind: row.kind });
  }
  return [...unique.values()];
}

function makeHeartbeatPayload(): ClusterHeartbeatPayload {
  const config = getClusterConfig();
  return {
    nodeId: config.nodeId,
    nodeUrl: config.nodeUrl,
    capacity: config.capacity,
    sources: localSourceAdvertisements()
  };
}

function validHeartbeatPayload(value: unknown): value is ClusterHeartbeatPayload {
  if (!value || typeof value !== 'object') return false;
  const input = value as Partial<ClusterHeartbeatPayload>;
  const nodeUrl = typeof input.nodeUrl === 'string'
    ? safeBaseUrl(input.nodeUrl, process.env.NODE_ENV !== 'production')
    : null;
  return typeof input.nodeId === 'string'
    && NODE_ID_PATTERN.test(input.nodeId)
    && Boolean(nodeUrl)
    && Number.isSafeInteger(input.capacity)
    && (input.capacity ?? 0) >= 1
    && (input.capacity ?? 0) <= 100
    && Array.isArray(input.sources)
    && input.sources.length <= 20000
    && input.sources.every((source) => Boolean(source)
      && SOURCE_KEY_PATTERN.test(source.sourceKey)
      && typeof source.sourceKind === 'string'
      && /^[a-z0-9_]{1,50}$/i.test(source.sourceKind));
}

export function isNodeRendezvousOwner(
  sourceKey: string,
  nodeId: string,
  memberNodeIds: readonly string[],
  nodes: readonly ClusterNode[]
): boolean {
  const members = new Set(memberNodeIds);
  const candidates = nodes.filter((node) =>
    members.has(node.nodeId) &&
    node.healthStatus === 'active' &&
    Number.isSafeInteger(node.capacity) &&
    node.capacity >= 1 &&
    NODE_ID_PATTERN.test(node.nodeId)
  );
  if (!candidates.some((node) => node.nodeId === nodeId)) return false;
  const owner = candidates.reduce((best, candidate) =>
    weightedRendezvousScore(sourceKey, candidate) < weightedRendezvousScore(sourceKey, best) ? candidate : best
  );
  return owner.nodeId === nodeId;
}

function weightedRendezvousScore(sourceKey: string, node: { nodeId: string; capacity: number }): number {
  const digest = createHash('sha256').update(sourceKey + '\0' + node.nodeId).digest();
  const uniform = Math.max(Number.EPSILON, (digest.readUInt32BE(0) + 1) / 0x100000001);
  return -Math.log(uniform) / Math.max(1, node.capacity);
}

function reconcileAssignments(client: ReturnType<typeof getDatabase>['sqlite'], nowMs: number): void {
  const cutoff = new Date(nowMs - NODE_TTL_MS - CLOCK_SKEW_MARGIN_MS).toISOString();
  client.prepare(
    "UPDATE cluster_nodes SET health_status = CASE WHEN last_heartbeat_at >= ? THEN 'active' ELSE 'stale' END"
  ).run(cutoff);
  const sourceRows = client.prepare(
    'SELECT DISTINCT source_key AS sourceKey FROM cluster_node_sources ORDER BY source_key'
  ).all() as Array<{ sourceKey: string }>;
  const readCandidates = client.prepare(
    'SELECT source.node_id AS nodeId, node.capacity AS capacity FROM cluster_node_sources source JOIN cluster_nodes node ON node.node_id = source.node_id WHERE source.source_key = ? AND source.enabled = 1 AND node.last_heartbeat_at >= ? ORDER BY source.node_id'
  );
  const readAssignment = client.prepare(
    'SELECT owner_node_id AS ownerNodeId, generation FROM cluster_source_assignments WHERE source_key = ?'
  );
  const writeAssignment = client.prepare(
    'INSERT INTO cluster_source_assignments (source_key, owner_node_id, generation, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(source_key) DO UPDATE SET owner_node_id = excluded.owner_node_id, generation = excluded.generation, updated_at = excluded.updated_at'
  );
  const removeLease = client.prepare('DELETE FROM cluster_source_leases WHERE source_key = ?');

  for (const { sourceKey } of sourceRows) {
    const candidates = readCandidates.all(sourceKey, cutoff) as Array<{ nodeId: string; capacity: number }>;
    if (!candidates.length) {
      removeLease.run(sourceKey);
      continue;
    }
    const owner = candidates.reduce((best, candidate) =>
      weightedRendezvousScore(sourceKey, candidate) < weightedRendezvousScore(sourceKey, best) ? candidate : best
    );
    const previous = readAssignment.get(sourceKey) as { ownerNodeId: string; generation: number } | undefined;
    if (previous?.ownerNodeId === owner.nodeId) continue;
    writeAssignment.run(sourceKey, owner.nodeId, (previous?.generation ?? 0) + 1, new Date(nowMs).toISOString());
    removeLease.run(sourceKey);
  }

  const assignmentKeys = client.prepare(
    'SELECT source_key AS sourceKey FROM cluster_source_assignments'
  ).all() as Array<{ sourceKey: string }>;
  const deleteAssignment = client.prepare('DELETE FROM cluster_source_assignments WHERE source_key = ?');
  const deleteLease = client.prepare('DELETE FROM cluster_source_leases WHERE source_key = ?');
  for (const { sourceKey } of assignmentKeys) {
    const hasReplica = client.prepare(
      'SELECT 1 FROM cluster_node_sources WHERE source_key = ? AND enabled = 1 LIMIT 1'
    ).get(sourceKey);
    if (!hasReplica) {
      deleteAssignment.run(sourceKey);
      deleteLease.run(sourceKey);
    }
  }
}

function readCoordinatorSnapshot(nowMs = Date.now()): ClusterSnapshot {
  const client = getDatabase().sqlite;
  const cutoff = new Date(nowMs - NODE_TTL_MS - CLOCK_SKEW_MARGIN_MS).toISOString();
  const nodes = client.prepare(
    'SELECT node_id AS nodeId, node_url AS nodeUrl, capacity, last_heartbeat_at AS lastHeartbeatAt, health_status AS healthStatus FROM cluster_nodes ORDER BY node_id'
  ).all() as ClusterNode[];
  const active = nodes.map((node) => ({
    ...node,
    healthStatus: Date.parse(node.lastHeartbeatAt) >= Date.parse(cutoff) ? 'active' as const : 'stale' as const
  }));
  const rows = client.prepare(
    'SELECT source_key AS sourceKey, owner_node_id AS ownerNodeId, generation FROM cluster_source_assignments'
  ).all() as Array<{ sourceKey: string; ownerNodeId: string; generation: number }>;
  const assignments: ClusterSnapshot['assignments'] = {};
  for (const row of rows) assignments[row.sourceKey] = { ownerNodeId: row.ownerNodeId, generation: row.generation };
  const sourceMembers: ClusterSnapshot['sourceMembers'] = {};
  const memberships = client.prepare(
    'SELECT source_key AS sourceKey, node_id AS nodeId FROM cluster_node_sources WHERE enabled = 1 ORDER BY source_key, node_id'
  ).all() as Array<{ sourceKey: string; nodeId: string }>;
  for (const membership of memberships) {
    if (!SOURCE_KEY_PATTERN.test(membership.sourceKey) || !NODE_ID_PATTERN.test(membership.nodeId)) continue;
    (sourceMembers[membership.sourceKey] ??= []).push(membership.nodeId);
  }
  return { nodes: active, sourceMembers, assignments, refreshedAt: nowMs };
}

export function getClusterSnapshot(): ClusterSnapshot {
  return {
    nodes: snapshot.nodes.map((node) => ({ ...node })),
    sourceMembers: Object.fromEntries(Object.entries(snapshot.sourceMembers).map(([key, nodes]) => [key, [...nodes]])),
    assignments: { ...snapshot.assignments },
    refreshedAt: snapshot.refreshedAt
  };
}

export function acceptClusterHeartbeat(value: unknown, nowMs = Date.now()): ClusterSnapshot {
  const config = getClusterConfig();
  if (!config.enabled || config.role !== 'coordinator') throw new Error('This node is not configured as the cluster coordinator.');
  if (!validHeartbeatPayload(value)) throw new Error('Invalid cluster heartbeat payload.');
  const input = value;
  const client = getDatabase().sqlite;
  const now = new Date(nowMs).toISOString();
  const nodeUrl = safeBaseUrl(input.nodeUrl, process.env.NODE_ENV !== 'production');
  if (!nodeUrl) throw new Error('Cluster node URL must be HTTPS (or loopback HTTP outside production).');
  client.transaction(() => {
    client.prepare(
      'INSERT INTO cluster_nodes (node_id, node_url, capacity, last_heartbeat_at, health_status, updated_at) VALUES (?, ?, ?, ?, \'active\', ?) ON CONFLICT(node_id) DO UPDATE SET node_url = excluded.node_url, capacity = excluded.capacity, last_heartbeat_at = excluded.last_heartbeat_at, health_status = \'active\', updated_at = excluded.updated_at'
    ).run(input.nodeId, nodeUrl, input.capacity, now, now);
    client.prepare('DELETE FROM cluster_node_sources WHERE node_id = ?').run(input.nodeId);
    const insertSource = client.prepare(
      'INSERT INTO cluster_node_sources (node_id, source_key, source_kind, enabled, updated_at) VALUES (?, ?, ?, 1, ?)'
    );
    for (const source of input.sources) insertSource.run(input.nodeId, source.sourceKey, source.sourceKind, now);
    reconcileAssignments(client, nowMs);
    client.prepare('DELETE FROM cluster_request_nonces WHERE expires_at <= ?').run(now);
  }).immediate();
  snapshot = readCoordinatorSnapshot(nowMs);
  return snapshot;
}

export function makeClusterAuthHeaders(rawBody: string, targetUrl: string | URL): Record<string, string> {
  const config = getClusterConfig();
  if (!config.enabled) throw new Error('Distributed cluster configuration is incomplete.');
  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const target = new URL(targetUrl.toString());
  const signature = createHmac('sha256', config.secret)
    .update(timestamp + '.' + nonce + '.POST.' + target.host.toLowerCase() + target.pathname + target.search + '.' + rawBody)
    .digest('hex');
  return {
    'content-type': 'application/json',
    'x-maxer-cluster-timestamp': timestamp,
    'x-maxer-cluster-nonce': nonce,
    'x-maxer-cluster-signature': signature
  };
}


export async function readClusterRequestBody(request: Request, maximumBytes: number): Promise<string | null> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > maximumBytes)) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function verifyClusterRequest(request: Request, rawBody: string, nowMs = Date.now()): boolean {
  const config = getClusterConfig();
  if (!config.enabled) return false;
  const timestamp = request.headers.get('x-maxer-cluster-timestamp') ?? '';
  const nonce = request.headers.get('x-maxer-cluster-nonce') ?? '';
  const signature = request.headers.get('x-maxer-cluster-signature') ?? '';
  if (!/^\d{10,16}$/.test(timestamp) || !/^[a-f0-9-]{36}$/i.test(nonce) || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const timestampMs = Number(timestamp);
  if (!Number.isSafeInteger(timestampMs) || Math.abs(nowMs - timestampMs) > 300000) return false;
  const target = new URL(request.url);
  const expected = createHmac('sha256', config.secret)
    .update(timestamp + '.' + nonce + '.' + request.method.toUpperCase() + '.' + target.host.toLowerCase() + target.pathname + target.search + '.' + rawBody)
    .digest();
  const supplied = Buffer.from(signature, 'hex');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return false;
  try {
    const client = getDatabase().sqlite;
    return client.transaction(() => {
      client.prepare('DELETE FROM cluster_request_nonces WHERE expires_at <= ?')
        .run(new Date(nowMs).toISOString());
      const result = client.prepare(
        'INSERT OR IGNORE INTO cluster_request_nonces (nonce, expires_at, created_at) VALUES (?, ?, ?)'
      ).run(nonce, new Date(nowMs + 300000).toISOString(), new Date(nowMs).toISOString());
      return result.changes === 1;
    }).immediate();
  } catch {
    return false;
  }
}

function coordinatorEndpoint(path: string): string {
  const config = getClusterConfig();
  if (!config.enabled || !config.coordinatorUrl) throw new Error('Cluster coordinator URL is not configured.');
  return new URL(path.replace(/^\/+/, ''), config.coordinatorUrl + '/').toString();
}

async function coordinatorPost(path: string, payload: unknown): Promise<unknown> {
  const body = JSON.stringify(payload);
  const endpoint = coordinatorEndpoint(path);
  const headers = makeClusterAuthHeaders(body, endpoint);
  const response = await fetchClusterPeer(endpoint, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error('Cluster coordinator returned HTTP ' + response.status + '.');
  const text = await readClusterPeerResponseText(response, 8 * 1024 * 1024);
  return JSON.parse(text) as unknown;
}

function applySnapshot(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const response = value as Partial<ClusterSnapshot>;
  if (!Array.isArray(response.nodes) || !response.assignments || typeof response.assignments !== 'object') return false;
  const nodes = response.nodes.filter((candidateNode): candidateNode is ClusterNode => Boolean(candidateNode)
    && typeof candidateNode.nodeId === 'string'
    && typeof candidateNode.nodeUrl === 'string'
    && Number.isSafeInteger(candidateNode.capacity)
    && typeof candidateNode.lastHeartbeatAt === 'string'
    && (candidateNode.healthStatus === 'active' || candidateNode.healthStatus === 'stale'));
  const sourceMembers: ClusterSnapshot['sourceMembers'] = {};
  if (!response.sourceMembers || typeof response.sourceMembers !== 'object' || Array.isArray(response.sourceMembers)) return false;
  for (const [key, members] of Object.entries(response.sourceMembers)) {
    if (!SOURCE_KEY_PATTERN.test(key) || !Array.isArray(members) || members.length > 20000) return false;
    const normalized = [...new Set(members.filter((nodeId): nodeId is string =>
      typeof nodeId === 'string' && NODE_ID_PATTERN.test(nodeId)
    ))];
    if (normalized.length !== members.length) return false;
    sourceMembers[key] = normalized;
  }
  const assignments: ClusterSnapshot['assignments'] = {};
  for (const [key, assignment] of Object.entries(response.assignments)) {
    if (SOURCE_KEY_PATTERN.test(key) && assignment && typeof assignment.ownerNodeId === 'string' && Number.isSafeInteger(assignment.generation)) {
      assignments[key] = { ownerNodeId: assignment.ownerNodeId, generation: assignment.generation };
    }
  }
  snapshot = { nodes, sourceMembers, assignments, refreshedAt: Date.now() };
  return true;
}

export async function refreshClusterMembership(force = false): Promise<boolean> {
  const config = getClusterConfig();
  if (!config.enabled) return false;
  if (!force && Date.now() - snapshot.refreshedAt < HEARTBEAT_INTERVAL_MS) return true;
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const payload = makeHeartbeatPayload();
      const result = config.role === 'coordinator'
        ? acceptClusterHeartbeat(payload)
        : await coordinatorPost('/api/cluster/heartbeat', payload);
      return applySnapshot(result);
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export function clusterSourceOwnedByThisNode(kind: string, identifier: string): boolean {
  const config = getClusterConfig();
  if (!config.enabled) return true;
  if (snapshot.refreshedAt === 0 || Date.now() - snapshot.refreshedAt > NODE_TTL_MS) return false;
  const self = snapshot.nodes.find((node) => node.nodeId === config.nodeId);
  const sourceKey = clusterSourceKey(kind, identifier);
  return Boolean(self &&
    self.healthStatus === 'active' &&
    Date.now() - Date.parse(self.lastHeartbeatAt) <= NODE_TTL_MS + CLOCK_SKEW_MARGIN_MS &&
    isNodeRendezvousOwner(sourceKey, config.nodeId, snapshot.sourceMembers[sourceKey] ?? [], snapshot.nodes));
}

export function getHealthyClusterPeers(): ClusterNode[] {
  const config = getClusterConfig();
  if (!config.enabled) return [];
  const cutoff = Date.now() - NODE_TTL_MS;
  return snapshot.nodes.filter((node) => node.nodeId !== config.nodeId
    && node.healthStatus === 'active'
    && Date.parse(node.lastHeartbeatAt) >= cutoff
    && Boolean(safeBaseUrl(node.nodeUrl, process.env.NODE_ENV !== 'production')));
}

function parseLeaseRequest(value: unknown): ClusterLeaseRequest | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Partial<ClusterLeaseRequest>;
  if (!['claim', 'heartbeat', 'release'].includes(input.action ?? '')
    || typeof input.nodeId !== 'string' || !NODE_ID_PATTERN.test(input.nodeId)
    || typeof input.workerId !== 'string' || input.workerId.length < 1 || input.workerId.length > 128
    || typeof input.sourceKey !== 'string' || !SOURCE_KEY_PATTERN.test(input.sourceKey)) return null;
  if (input.action !== 'claim'
    && (typeof input.token !== 'string' || input.token.length < 16 || !Number.isSafeInteger(input.generation))) return null;
  return input as ClusterLeaseRequest;
}

export function acceptClusterLeaseRequest(value: unknown, nowMs = Date.now()): { acquired: boolean; lease?: DistributedSourceLease; reason?: string } {
  const config = getClusterConfig();
  if (!config.enabled || config.role !== 'coordinator') throw new Error('This node is not configured as the cluster coordinator.');
  const input = parseLeaseRequest(value);
  if (!input) throw new Error('Invalid distributed lease request.');
  const client = getDatabase().sqlite;
  const now = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + LEASE_TTL_MS).toISOString();
  const leaseExpiryCutoff = new Date(nowMs - CLOCK_SKEW_MARGIN_MS).toISOString();
  const healthyNode = client.prepare(
    'SELECT 1 FROM cluster_nodes WHERE node_id = ? AND last_heartbeat_at >= ?'
  ).get(input.nodeId, new Date(nowMs - NODE_TTL_MS - CLOCK_SKEW_MARGIN_MS).toISOString());
  if (!healthyNode) return { acquired: false, reason: 'node_unhealthy' };

  if (input.action === 'claim') {
    return client.transaction(() => {
      const members = client.prepare(
        'SELECT source.node_id AS nodeId, node.capacity AS capacity, node.last_heartbeat_at AS lastHeartbeatAt FROM cluster_node_sources source JOIN cluster_nodes node ON node.node_id = source.node_id WHERE source.source_key = ? AND source.enabled = 1 AND node.last_heartbeat_at >= ? ORDER BY source.node_id'
      ).all(input.sourceKey, new Date(nowMs - NODE_TTL_MS - CLOCK_SKEW_MARGIN_MS).toISOString()) as Array<{
        nodeId: string; capacity: number; lastHeartbeatAt: string;
      }>;
      const candidateNodes = members.map((member) => ({
        nodeId: member.nodeId,
        nodeUrl: '',
        capacity: member.capacity,
        lastHeartbeatAt: member.lastHeartbeatAt,
        healthStatus: 'active' as const
      }));
      if (!isNodeRendezvousOwner(input.sourceKey, input.nodeId, candidateNodes.map((node) => node.nodeId), candidateNodes)) {
        return { acquired: false, reason: 'not_assigned' };
      }
      const assignment = client.prepare(
        'SELECT owner_node_id AS ownerNodeId, generation FROM cluster_source_assignments WHERE source_key = ?'
      ).get(input.sourceKey) as { ownerNodeId: string; generation: number } | undefined;
      if (!assignment) return { acquired: false, reason: 'not_assigned' };
      const existing = client.prepare(
        'SELECT node_id AS nodeId, worker_id AS workerId, lease_token AS token, generation, expires_at AS expiresAt FROM cluster_source_leases WHERE source_key = ?'
      ).get(input.sourceKey) as { nodeId: string; workerId: string; token: string; generation: number; expiresAt: string } | undefined;
      if (existing && existing.expiresAt > leaseExpiryCutoff
        && (existing.nodeId !== input.nodeId || existing.workerId !== input.workerId || existing.generation !== assignment.generation)) {
        return { acquired: false, reason: 'lease_held' };
      }
      const generation = assignment.ownerNodeId === input.nodeId ? assignment.generation : assignment.generation + 1;
      if (generation !== assignment.generation) {
        client.prepare('UPDATE cluster_source_assignments SET owner_node_id = ?, generation = ?, updated_at = ? WHERE source_key = ?')
          .run(input.nodeId, generation, now, input.sourceKey);
      }
      const token = existing && existing.expiresAt > leaseExpiryCutoff && existing.generation === generation
        ? existing.token
        : randomUUID();
      client.prepare(
        'INSERT INTO cluster_source_leases (source_key, node_id, worker_id, lease_token, generation, expires_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(source_key) DO UPDATE SET node_id = excluded.node_id, worker_id = excluded.worker_id, lease_token = excluded.lease_token, generation = excluded.generation, expires_at = excluded.expires_at, updated_at = excluded.updated_at'
      ).run(input.sourceKey, input.nodeId, input.workerId, token, generation, expiresAt, now);
      return {
        acquired: true,
        lease: { sourceKey: input.sourceKey, nodeId: input.nodeId, workerId: input.workerId, token, generation, expiresAt }
      };
    }).immediate();
  }

  if (input.action === 'heartbeat') {
    const changed = client.prepare(
      'UPDATE cluster_source_leases SET expires_at = ?, updated_at = ? WHERE source_key = ? AND node_id = ? AND worker_id = ? AND lease_token = ? AND generation = ? AND expires_at > ? AND EXISTS (SELECT 1 FROM cluster_source_assignments assignment WHERE assignment.source_key = cluster_source_leases.source_key AND assignment.owner_node_id = cluster_source_leases.node_id AND assignment.generation = cluster_source_leases.generation)'
    ).run(expiresAt, now, input.sourceKey, input.nodeId, input.workerId, input.token, input.generation, leaseExpiryCutoff);
    return { acquired: changed.changes === 1, ...(changed.changes === 1 ? {} : { reason: 'lease_lost' }) };
  }

  const changed = client.prepare(
    'DELETE FROM cluster_source_leases WHERE source_key = ? AND node_id = ? AND worker_id = ? AND lease_token = ? AND generation = ?'
  ).run(input.sourceKey, input.nodeId, input.workerId, input.token, input.generation);
  return { acquired: changed.changes === 1, ...(changed.changes === 1 ? {} : { reason: 'lease_lost' }) };
}

async function sendLeaseRequest(payload: ClusterLeaseRequest): Promise<{ acquired: boolean; lease?: DistributedSourceLease }> {
  const config = getClusterConfig();
  try {
    const result = config.role === 'coordinator'
      ? acceptClusterLeaseRequest(payload)
      : await coordinatorPost('/api/cluster/leases', payload);
    if (!result || typeof result !== 'object') return { acquired: false };
    const response = result as { acquired?: unknown; lease?: unknown };
    if (response.acquired !== true) return { acquired: false };
    if (payload.action === 'claim') {
      if (!response.lease || typeof response.lease !== 'object') return { acquired: false };
      const lease = response.lease as DistributedSourceLease;
      if (typeof lease.token !== 'string' || !Number.isSafeInteger(lease.generation)) return { acquired: false };
      return { acquired: true, lease };
    }
    return { acquired: true };
  } catch {
    return { acquired: false };
  }
}

export async function claimDistributedSourceLease(kind: string, identifier: string, workerId: string): Promise<DistributedSourceLease | null> {
  const config = getClusterConfig();
  if (!config.enabled || !clusterSourceOwnedByThisNode(kind, identifier)) return null;
  const sourceKey = clusterSourceKey(kind, identifier);
  const result = await sendLeaseRequest({ action: 'claim', nodeId: config.nodeId, workerId, sourceKey });
  return result.acquired ? result.lease ?? null : null;
}

export async function heartbeatDistributedSourceLease(lease: DistributedSourceLease): Promise<boolean> {
  const result = await sendLeaseRequest({
    action: 'heartbeat', nodeId: lease.nodeId, workerId: lease.workerId,
    sourceKey: lease.sourceKey, token: lease.token, generation: lease.generation
  });
  return result.acquired;
}

export async function releaseDistributedSourceLease(lease: DistributedSourceLease): Promise<void> {
  await sendLeaseRequest({
    action: 'release', nodeId: lease.nodeId, workerId: lease.workerId,
    sourceKey: lease.sourceKey, token: lease.token, generation: lease.generation
  });
}
