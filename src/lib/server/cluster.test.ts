import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  acceptClusterHeartbeat,
  acceptClusterLeaseRequest,
  clusterSourceKey,
  makeClusterAuthHeaders,
  isNodeRendezvousOwner,
  verifyClusterRequest
} from './cluster.js';

const originalEnvironment = new Map([
  'MAXER_DATA_DIR',
  'MAXER_CLUSTER_NODE_ID',
  'MAXER_CLUSTER_NODE_URL',
  'MAXER_CLUSTER_ROLE',
  'MAXER_CLUSTER_COORDINATOR_URL',
  'MAXER_CLUSTER_SHARED_SECRET',
  'MAXER_CLUSTER_NODE_CAPACITY'
].map((key) => [key, process.env[key]]));
let testDirectory: string | undefined;

function resetCluster(): void {
  const client = getDatabase().sqlite;
  client.prepare('DELETE FROM cluster_request_nonces').run();
  client.prepare('DELETE FROM cluster_source_leases').run();
  client.prepare('DELETE FROM cluster_source_assignments').run();
  client.prepare('DELETE FROM cluster_node_sources').run();
  client.prepare('DELETE FROM cluster_nodes').run();
}

function heartbeat(nodeId: string, sourceKey: string, nowMs: number) {
  return acceptClusterHeartbeat({
    nodeId,
    nodeUrl: 'https://' + nodeId + '.example.test',
    capacity: 1,
    sources: [{ sourceKey, sourceKind: 'greenhouse' }]
  }, nowMs);
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-cluster-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  process.env.MAXER_CLUSTER_NODE_ID = 'coordinator-test';
  process.env.MAXER_CLUSTER_NODE_URL = 'https://coordinator.example.test';
  process.env.MAXER_CLUSTER_ROLE = 'coordinator';
  process.env.MAXER_CLUSTER_COORDINATOR_URL = '';
  process.env.MAXER_CLUSTER_SHARED_SECRET = 'a'.repeat(64);
  process.env.MAXER_CLUSTER_NODE_CAPACITY = '1';
  getDatabase();
});

afterEach(resetCluster);

afterAll(() => {
  getDatabase().sqlite.close();
  for (const [key, value] of originalEnvironment) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('independent database cluster coordination', () => {
  it('derives stable source identity hashes from canonical kind and identifier', () => {
    const firstNodeKey = clusterSourceKey('greenhouse', 'https://boards.greenhouse.io/acme/jobs?b=2&a=1#jobs');
    const secondNodeKey = clusterSourceKey(' GREENHOUSE ', 'https://boards.greenhouse.io/acme/jobs?a=1&b=2');
    expect(firstNodeKey).toBe(secondNodeKey);
  });

  it('assigns a replicated source and fences concurrent claims with a renewable lease', () => {
    const now = Date.now();
    const sourceKey = clusterSourceKey('greenhouse', 'shared-retailer-board');
    let snapshot = heartbeat('node-a', sourceKey, now);
    snapshot = heartbeat('node-b', sourceKey, now);
    const assignment = snapshot.assignments[sourceKey];
    expect(assignment).toBeDefined();

    const claim = acceptClusterLeaseRequest({
      action: 'claim',
      nodeId: assignment!.ownerNodeId,
      workerId: 'worker-one',
      sourceKey
    }, now + 1000);
    expect(claim.acquired).toBe(true);
    expect(claim.lease?.generation).toBe(assignment!.generation);

    const duplicate = acceptClusterLeaseRequest({
      action: 'claim',
      nodeId: assignment!.ownerNodeId,
      workerId: 'worker-two',
      sourceKey
    }, now + 2000);
    expect(duplicate.acquired).toBe(false);
    expect(duplicate.reason).toBe('lease_held');

    const renewed = acceptClusterLeaseRequest({
      action: 'heartbeat',
      nodeId: assignment!.ownerNodeId,
      workerId: 'worker-one',
      sourceKey,
      token: claim.lease!.token,
      generation: claim.lease!.generation
    }, now + 3000);
    expect(renewed.acquired).toBe(true);

    const released = acceptClusterLeaseRequest({
      action: 'release',
      nodeId: assignment!.ownerNodeId,
      workerId: 'worker-one',
      sourceKey,
      token: claim.lease!.token,
      generation: claim.lease!.generation
    }, now + 4000);
    expect(released.acquired).toBe(true);
  });

  it('does not replace an expired lease until the clock-skew safety margin has passed', () => {
    const now = Date.now();
    const sourceKey = clusterSourceKey('greenhouse', 'clock-skew-board');
    const snapshot = heartbeat('node-a', sourceKey, now);
    const owner = snapshot.assignments[sourceKey]!.ownerNodeId;
    const initial = acceptClusterLeaseRequest({
      action: 'claim', nodeId: owner, workerId: 'clock-worker-1', sourceKey
    }, now + 1000);
    expect(initial.acquired).toBe(true);

    const afterNominalExpiry = Date.parse(initial.lease!.expiresAt) + 5000;
    heartbeat(owner, sourceKey, afterNominalExpiry);
    const blocked = acceptClusterLeaseRequest({
      action: 'claim', nodeId: owner, workerId: 'clock-worker-2', sourceKey
    }, afterNominalExpiry);
    expect(blocked).toMatchObject({ acquired: false, reason: 'lease_held' });

    const afterSafetyMargin = Date.parse(initial.lease!.expiresAt) + 11000;
    const reclaimed = acceptClusterLeaseRequest({
      action: 'claim', nodeId: owner, workerId: 'clock-worker-2', sourceKey
    }, afterSafetyMargin);
    expect(reclaimed.acquired).toBe(true);
  });

  it('lets each node independently calculate the same weighted rendezvous owner', () => {
    const sourceKey = clusterSourceKey('greenhouse', 'node-local-rendezvous');
    const nodes = [
      { nodeId: 'node-a', nodeUrl: 'https://a.example.test', capacity: 1, lastHeartbeatAt: new Date().toISOString(), healthStatus: 'active' as const },
      { nodeId: 'node-b', nodeUrl: 'https://b.example.test', capacity: 3, lastHeartbeatAt: new Date().toISOString(), healthStatus: 'active' as const },
      { nodeId: 'node-c', nodeUrl: 'https://c.example.test', capacity: 2, lastHeartbeatAt: new Date().toISOString(), healthStatus: 'active' as const }
    ];
    const membership = ['node-a', 'node-b', 'node-c'];
    const owners = membership.filter((nodeId) => isNodeRendezvousOwner(sourceKey, nodeId, membership, nodes));
    const reverseOwners = membership.slice().reverse().filter((nodeId) =>
      isNodeRendezvousOwner(sourceKey, nodeId, membership.slice().reverse(), nodes.slice().reverse())
    );
    expect(owners).toHaveLength(1);
    expect(reverseOwners).toEqual(owners);
    expect(isNodeRendezvousOwner(sourceKey, 'node-removed', membership, nodes)).toBe(false);
  });

  it('advances the generation when lease arbitration observes a node-local owner change', () => {
    const now = Date.now();
    const sourceKey = clusterSourceKey('greenhouse', 'lease-owner-change');
    heartbeat('node-a', sourceKey, now);
    const snapshot = heartbeat('node-b', sourceKey, now);
    const previous = snapshot.assignments[sourceKey]!;
    const nextOwner = previous.ownerNodeId === 'node-a' ? 'node-b' : 'node-a';

    getDatabase().sqlite.prepare(
      'UPDATE cluster_node_sources SET enabled = 0 WHERE source_key = ? AND node_id = ?'
    ).run(sourceKey, previous.ownerNodeId);

    const claim = acceptClusterLeaseRequest({
      action: 'claim',
      nodeId: nextOwner,
      workerId: 'reassigned-worker',
      sourceKey
    }, now + 1000);

    expect(claim.acquired).toBe(true);
    expect(claim.lease?.nodeId).toBe(nextOwner);
    expect(claim.lease?.generation).toBe(previous.generation + 1);
    expect(getDatabase().sqlite.prepare(
      'SELECT owner_node_id AS ownerNodeId, generation FROM cluster_source_assignments WHERE source_key = ?'
    ).get(sourceKey)).toEqual({
      ownerNodeId: nextOwner,
      generation: previous.generation + 1
    });
  });

  it('reassigns a source when its owner stops heartbeating', () => {
    const now = Date.now();
    const sourceKey = clusterSourceKey('greenhouse', 'failover-board');
    let snapshot = heartbeat('node-a', sourceKey, now);
    snapshot = heartbeat('node-b', sourceKey, now);
    const previous = snapshot.assignments[sourceKey]!;
    const survivor = previous.ownerNodeId === 'node-a' ? 'node-b' : 'node-a';

    snapshot = heartbeat(survivor, sourceKey, now + 80000);

    expect(snapshot.nodes.find((node) => node.nodeId === previous.ownerNodeId)?.healthStatus).toBe('stale');
    expect(snapshot.assignments[sourceKey]?.ownerNodeId).toBe(survivor);
    expect(snapshot.assignments[sourceKey]?.generation).toBe(previous.generation + 1);
  });


  it('binds signed requests to their exact method and endpoint', () => {
    const body = JSON.stringify({ action: 'test' });
    const headers = makeClusterAuthHeaders(body, 'https://coordinator.example.test/api/cluster/heartbeat');
    const wrongEndpoint = new Request('https://coordinator.example.test/api/cluster/leases', {
      method: 'POST',
      headers,
      body
    });
    expect(verifyClusterRequest(wrongEndpoint, body)).toBe(false);
  });

  it('authenticates cluster calls and rejects nonce replay', () => {
    const body = JSON.stringify({ action: 'test' });
    const request = new Request('https://coordinator.example.test/api/cluster/heartbeat', {
      method: 'POST',
      headers: makeClusterAuthHeaders(body, 'https://coordinator.example.test/api/cluster/heartbeat'),
      body
    });

    expect(verifyClusterRequest(request, body)).toBe(true);
    expect(verifyClusterRequest(request, body)).toBe(false);
  });
});
