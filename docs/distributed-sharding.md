# Independent database sharding

Maxer can run multiple application/worker nodes with separate SQLite databases. Each node owns its local job data and source checkpoints. A coordinator database stores only cluster membership, source assignments, and distributed lease state; job results are federated between nodes over authenticated HTTPS requests.

## Node roles

Every node needs a unique stable ID, a public base URL, a shared cluster secret of at least 32 characters, and its own persistent `MAXER_DATA_DIR`.

Coordinator:

```env
MAXER_CLUSTER_NODE_ID=coordinator-1
MAXER_CLUSTER_NODE_URL=https://maxer-coordinator.example.com
MAXER_CLUSTER_ROLE=coordinator
MAXER_CLUSTER_SHARED_SECRET=<same-random-secret-on-every-node>
MAXER_CLUSTER_NODE_CAPACITY=2
```

Worker:

```env
MAXER_CLUSTER_NODE_ID=worker-1
MAXER_CLUSTER_NODE_URL=https://maxer-worker-1.example.com
MAXER_CLUSTER_ROLE=worker
MAXER_CLUSTER_COORDINATOR_URL=https://maxer-coordinator.example.com
MAXER_CLUSTER_SHARED_SECRET=<same-random-secret-on-every-node>
MAXER_CLUSTER_NODE_CAPACITY=1
```

Generate a secret with `openssl rand -hex 32`. Use HTTPS URLs in production. HTTP is accepted only for loopback URLs outside production. Give every node a separate persistent data directory and run both the app and `npm run worker` on each node.

## Source replication and placement

Each node must have the same enabled source configuration and valid local source-access approval for any source it may crawl. The coordinator does not copy credentials or permission evidence between databases. Each node advertises a SHA-256 fingerprint of each enabled source. Weighted rendezvous hashing chooses one live replica as the owner; the capacity setting controls relative placement weight.

Only nodes that advertise the exact same source kind and normalized identifier are eligible to own or take over that source. The coordinator publishes the current source-membership list and node capacity/health metadata; every node calculates the weighted rendezvous winner locally from that same list. A node without the source configuration and local permission evidence is never assigned that source. This is intentional: a cluster failover must not bypass a source's access policy. The coordinator retains the monotonically increasing assignment generation used to fence stale workers and independently recalculates the expected winner when it arbitrates lease claims.

When a node has not heartbeated for 75 seconds, it is marked stale. The next coordinator reconciliation rebalances its sources among healthy advertising replicas. Reassignment increments a fencing generation and removes the previous lease.

## Distributed leases and health

Workers heartbeat membership every 15 seconds. Source leases last 90 seconds and workers renew them during a crawl. The coordinator applies a 10-second clock-skew safety margin before reclaiming an expired lease, so a lease that is just past its nominal expiry is not immediately reassigned. A lease is bound to the source, node, worker, random token, and assignment generation. Heartbeat and release calls must present the current token and generation. Lease claims are serialized in the coordinator database, so independent local SQLite files cannot independently claim the same source.

Cluster API requests use an HMAC-SHA256 signature bound to the timestamp, unique nonce, HTTP method, request host/path, and exact request body. Timestamps outside a five-minute window and replayed nonces are rejected. Expired nonce rows are pruned during heartbeat and request verification. Internal calls use bounded request timeouts and request/response size limits. The shared secret makes cluster membership a trusted-node boundary; only deploy nodes you control with the same secret.

## Federated jobs

The authenticated local `GET /api/jobs` endpoint syncs public source-backed postings from healthy peers and returns the local ranked list. Peer calls use signed internal endpoints and have bounded timeouts and response sizes. A peer only exports jobs associated with a configured source; manually entered jobs, resume data, applications, saved/hidden dispositions, and recommendation feedback are not federated.

Imported records are locally re-scored against that node's preferences, deduplicated by normalized employer/title/location and posting URL, and refreshed on a 30-second peer-sync interval. Mirrored postings age out of the visible list after 30 days without a refresh. Existing local save, hide, category, and application actions work because the mirror is stored as a local job posting.

## Operations

- Apply migrations through `npm run worker` or application startup on every node, including the coordinator.
- Keep each `MAXER_DATA_DIR` on persistent storage and back up each node independently.
- Verify membership and ownership using the authenticated `GET /api/cluster/status` endpoint.
- Make sure each eligible source is configured and approved on at least two nodes when failover is required.
- Keep clocks synchronized across nodes; request signatures have a five-minute clock-skew tolerance.
- If the coordinator is unavailable, workers fail closed and stop claiming new distributed source leases. Already-running requests may finish, but a worker cannot renew its lease.

## Limits and failure behavior

- The coordinator is a single point of coordination. The current implementation has no coordinator election or consensus protocol; deploy it with persistent storage, backups, monitoring, and an availability plan.
- If the coordinator is unavailable, workers fail closed for new distributed claims and cannot renew a current lease. The local queue and SQLite data remain on each node.
- Failover only works for sources advertised by another healthy node with the same normalized source kind and identifier and its own valid source permission policy. Source credentials, source access approvals, and employer-specific permission evidence are never copied between nodes.
- Local job deletions are propagated to peers as origin-scoped 30-day tombstones. Tombstones are exchanged over the authenticated peer jobs endpoint; receivers remove only that origin's mirror and close a canonical posting only when no other source or manual URL still backs it. Workspace erasure emits tombstones before removing local job data. Tombstones contain node/job identifiers and timestamps, not job content or personal application data.
- The peer exporter returns only locally source-backed public postings. Imported mirrors and manual jobs are not re-exported. Personal application data, resume files, vault credentials, saved/hidden states, and recommendation feedback remain local to each node.
- Federated peer requests are bounded and run in small batches. Results are fetched with the active text/location/employment filters, imported as local mirrors, and re-scored against each node's preferences. This is replicated search, not a shared database or strongly consistent global ranking service.
- Keep node clocks synchronized. Revoke the shared cluster secret and rotate it on every node if a node is compromised or removed from the cluster.
