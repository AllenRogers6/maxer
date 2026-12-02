// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash, randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { getSourceAdapter } from './source-adapters.js';
import { sourceRequestBudgetLimit } from './discovery-intelligence.js';
import { SOURCE_JOB_CAPABILITIES, type SourceAccessStatus, type SourceCapability, type SourceJobCapability, type SourcePermissionBasis } from './source-adapter.js';
import type { SourceKind } from './sources.js';

interface SourceAccessCapabilityState {
  capability: SourceJobCapability;
  allowed: boolean;
  usesDefault: boolean;
  permissionBasis: SourcePermissionBasis | null;
  evidenceUrl: string | null;
}

interface SourceAccessMetadata {
  accessType: string;
  host: string;
  status: SourceAccessStatus;
  evidenceUrl: string | null;
  termsUrl: string | null;
  attributionText: string | null;
  retentionDays: number | null;
  requestsPerMinute: number;
  maxPages: number;
  reviewNotes: string | null;
  reviewedAt: string | null;
  approvalExpiresAt: string | null;
  robotsCheckedAt: string | null;
  robotsStatus: string | null;
  robotsEvidenceHash: string | null;
}

export interface SourceAccessPolicy extends SourceAccessMetadata {
  id: string;
  sourceConfigurationId: string;
  sourceKind: SourceKind;
  displayName: string;
  identifier: string;
  capabilities: SourceAccessCapabilityState[];
}

export interface SourceAccessPolicyInput {
  status: SourceAccessStatus;
  evidenceUrl: string | null;
  termsUrl: string | null;
  attributionText: string | null;
  retentionDays: number | null;
  requestsPerMinute: number;
  maxPages: number;
  reviewNotes: string | null;
  approvalExpiresAt?: string | null;
  capabilities: Array<{
    capability: SourceCapability;
    allowed: boolean;
    usesDefault?: boolean | undefined;
    permissionBasis: SourcePermissionBasis | null;
    evidenceUrl: string | null;
  }>;
}

export class SourcePermissionError extends Error {
  readonly code = 'SOURCE_PERMISSION_REQUIRED';
  constructor(readonly deniedCapabilities: SourceCapability[]) {
    super('Source access is not approved for: ' + deniedCapabilities.join(', ') + '.');
    this.name = 'SourcePermissionError';
  }
}

type SourceRow = SourceAccessMetadata & {
  id: string;
  sourceConfigurationId: string;
  kind: SourceKind;
  displayName: string;
  identifier: string;
};

type CapabilityRow = {
  capability: SourceJobCapability;
  allowed: number;
  usesDefault: number;
  permissionBasis: SourcePermissionBasis | null;
  evidenceUrl: string | null;
};

const nowIso = () => new Date().toISOString();

export type SourceAccessDefaults = Record<SourceJobCapability, boolean>;

const DEFAULT_SOURCE_ACCESS_DEFAULTS: SourceAccessDefaults = {
  'jobs.discover': true,
  'jobs.fetch_details': true,
  'jobs.store': true,
  'jobs.display': true,
};

export function getSourceAccessDefaults(): SourceAccessDefaults {
  const rows = getDatabase().sqlite.prepare(
    'SELECT capability, allowed FROM source_access_defaults'
  ).all() as Array<{ capability: SourceJobCapability; allowed: number }>;
  const defaults = { ...DEFAULT_SOURCE_ACCESS_DEFAULTS };
  for (const row of rows) defaults[row.capability] = row.allowed === 1;
  return defaults;
}

export function resetSourceAccessDefaults(): void {
  const client = getDatabase().sqlite;
  const time = nowIso();
  const upsert = client.prepare(
    'INSERT INTO source_access_defaults (capability, allowed, updated_at) VALUES (?, ?, ?) ON CONFLICT(capability) DO UPDATE SET allowed = excluded.allowed, updated_at = excluded.updated_at'
  );
  client.transaction(() => {
    for (const capability of SOURCE_JOB_CAPABILITIES) {
      upsert.run(capability, DEFAULT_SOURCE_ACCESS_DEFAULTS[capability] ? 1 : 0, time);
    }
  })();
}

export function saveSourceAccessDefaults(defaults: SourceAccessDefaults): SourceAccessDefaults {
  for (const capability of SOURCE_JOB_CAPABILITIES) {
    if (typeof defaults[capability] !== 'boolean') throw new Error('Every source permission default must be set.');
  }
  const client = getDatabase().sqlite;
  const time = nowIso();
  client.transaction(() => {
    const update = client.prepare(
      'INSERT INTO source_access_defaults (capability, allowed, updated_at) VALUES (?, ?, ?) ON CONFLICT(capability) DO UPDATE SET allowed = excluded.allowed, updated_at = excluded.updated_at'
    );
    for (const capability of SOURCE_JOB_CAPABILITIES) {
      update.run(capability, defaults[capability] ? 1 : 0, time);
    }
    client.prepare('INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(randomUUID(), 'source_access_defaults.updated', 'source_access_defaults', 'global', time);
  })();
  return getSourceAccessDefaults();
}

const TRUSTED_PUBLIC_API_SOURCE_KINDS: ReadonlySet<SourceKind> = new Set([
  'greenhouse', 'lever', 'ashby', 'breezy', 'recruitee', 'teamtailor', 'workday', 'smartrecruiters', 'workable', 'personio', 'jobicy', 'remoteok', 'adzuna', 'usajobs', 'careeronestop', 'jooble', 'himalayas'
]);

export function requiresSourceAccessPolicy(kind: SourceKind): boolean {
  return !TRUSTED_PUBLIC_API_SOURCE_KINDS.has(kind);
}

export function ensureSourceAccessPolicy(sourceConfigurationId: string, kind: SourceKind): string {
  const client = getDatabase().sqlite;
  const adapter = getSourceAdapter(kind);
  const source = client.prepare('SELECT kind, identifier FROM source_configurations WHERE id = ?').get(sourceConfigurationId) as { kind: SourceKind; identifier: string } | undefined;
  if (!source) throw new Error('Source configuration was not found.');
  const tenantUrlKinds = ["bamboohr","jazzhr","rippling","paylocity","ukg","oracle_recruiting","successfactors","icims","neogov"];
  const workdayHost = source.kind === 'workday' ? source.identifier.split('/')[0] : undefined;
  if (source.kind === 'workday' && !workdayHost) {
    throw new Error('The Workday source identifier is missing its tenant host.');
  }
  const host = source.kind === 'rippling'
    ? 'api.rippling.com'
    : source.kind === 'jazzhr'
      ? 'app.jazz.co'
      : source.kind === 'public_page' || tenantUrlKinds.includes(source.kind)
      ? new URL(source.identifier).hostname
      : source.kind === 'workday'
        ? workdayHost
        : adapter.endpointHost;
  client.prepare(`
    INSERT OR IGNORE INTO source_access_policies (
      id, source_configuration_id, access_type, host, status, evidence_url,
      requests_per_minute, max_pages, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'unreviewed', ?, ?, ?, ?, ?)
  `).run(
    randomUUID(), sourceConfigurationId, source.kind === 'public_page' ? 'public_page' : adapter.accessType, host,
    adapter.documentationUrl, adapter.defaultRequestsPerMinute, adapter.maxPages, nowIso(), nowIso()
  );
  const policy = client.prepare('SELECT id FROM source_access_policies WHERE source_configuration_id = ?')
    .get(sourceConfigurationId) as { id: string } | undefined;
  if (!policy) throw new Error('Source access policy could not be initialized.');
  const insertCapability = client.prepare(`
    INSERT OR IGNORE INTO source_access_capabilities (
      policy_id, capability, allowed, uses_default, created_at, updated_at
    ) VALUES (?, ?, 0, 1, ?, ?)
  `);
  const time = nowIso();
  for (const capability of adapter.capabilities) {
    insertCapability.run(policy.id, capability, time, time);
  }
  return policy.id;
}

function readSourceRow(sourceConfigurationId: string): SourceRow | null {
  return getDatabase().sqlite.prepare(`
    SELECT p.id, s.id AS sourceConfigurationId, s.kind, s.display_name AS displayName,
      s.identifier, p.access_type AS accessType, p.host, p.status,
      p.evidence_url AS evidenceUrl, p.terms_url AS termsUrl,
      p.attribution_text AS attributionText, p.retention_days AS retentionDays,
      p.requests_per_minute AS requestsPerMinute, p.max_pages AS maxPages,
      p.review_notes AS reviewNotes, p.reviewed_at AS reviewedAt,
      p.approval_expires_at AS approvalExpiresAt, p.robots_checked_at AS robotsCheckedAt,
      p.robots_status AS robotsStatus, p.robots_evidence_hash AS robotsEvidenceHash
    FROM source_access_policies p
    JOIN source_configurations s ON s.id = p.source_configuration_id
    WHERE s.id = ?
  `).get(sourceConfigurationId) as SourceRow | null;
}

function mapSourceAccessPolicy(
  row: SourceRow,
  stored: CapabilityRow[],
  defaults: SourceAccessDefaults
): SourceAccessPolicy {
  const storedByCapability = new Map(stored.map((item) => [item.capability, item]));
  const adapter = getSourceAdapter(row.kind);
  const status: SourceAccessStatus = row.status === 'approved' && row.approvalExpiresAt && Date.parse(row.approvalExpiresAt) <= Date.now()
    ? 'expired'
    : row.status;
  const permissionsRestricted = status === 'revoked' || status === 'restricted' || status === 'expired';
  return {
    id: row.id,
    sourceConfigurationId: row.sourceConfigurationId,
    sourceKind: row.kind,
    displayName: row.displayName,
    identifier: row.identifier,
    accessType: row.accessType,
    host: row.host,
    status,
    evidenceUrl: row.evidenceUrl,
    termsUrl: row.termsUrl,
    attributionText: row.attributionText,
    retentionDays: row.retentionDays,
    requestsPerMinute: row.requestsPerMinute,
    maxPages: row.maxPages,
    reviewNotes: row.reviewNotes,
    reviewedAt: row.reviewedAt,
    approvalExpiresAt: row.approvalExpiresAt,
    robotsCheckedAt: row.robotsCheckedAt,
    robotsStatus: row.robotsStatus,
    robotsEvidenceHash: row.robotsEvidenceHash,
    capabilities: adapter.capabilities.map((capability) => {
      const item = storedByCapability.get(capability);
      return {
        capability,
        allowed: !permissionsRestricted && (item?.usesDefault === 1 ? defaults[capability] : item?.allowed === 1),
        usesDefault: item?.usesDefault === 1,
        permissionBasis: item?.permissionBasis ?? null,
        evidenceUrl: item?.evidenceUrl ?? null
      };
    })
  };
}

export function getSourceAccessPolicy(sourceConfigurationId: string): SourceAccessPolicy | null {
  const client = getDatabase().sqlite;
  const source = client.prepare('SELECT kind FROM source_configurations WHERE id = ?')
    .get(sourceConfigurationId) as { kind: SourceKind } | undefined;
  if (!source) return null;
  ensureSourceAccessPolicy(sourceConfigurationId, source.kind);
  const row = readSourceRow(sourceConfigurationId);
  if (!row) return null;
  const stored = client.prepare(`
    SELECT capability, allowed, uses_default AS usesDefault, permission_basis AS permissionBasis, evidence_url AS evidenceUrl
    FROM source_access_capabilities WHERE policy_id = ?
  `).all(row.id) as CapabilityRow[];
  return mapSourceAccessPolicy(row, stored, getSourceAccessDefaults());
}

export function getSourceAccessPolicies(
  sourceConfigurationIds: string[],
  defaults: SourceAccessDefaults = getSourceAccessDefaults()
): Record<string, SourceAccessPolicy | null> {
  if (!sourceConfigurationIds.length) return {};
  const uniqueIds = [...new Set(sourceConfigurationIds)];
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const client = getDatabase().sqlite;
  const existing = client.prepare(`
    SELECT source.id, source.kind, policy.id AS policyId
    FROM source_configurations source
    LEFT JOIN source_access_policies policy ON policy.source_configuration_id = source.id
    WHERE source.id IN (${placeholders})
  `).all(...uniqueIds) as Array<{ id: string; kind: SourceKind; policyId: string | null }>;

  for (const source of existing) {
    if (!source.policyId) ensureSourceAccessPolicy(source.id, source.kind);
  }

  const rows = client.prepare(`
    SELECT policy.id, source.id AS sourceConfigurationId, source.kind,
      source.display_name AS displayName, source.identifier,
      policy.access_type AS accessType, policy.host, policy.status,
      policy.evidence_url AS evidenceUrl, policy.terms_url AS termsUrl,
      policy.attribution_text AS attributionText, policy.retention_days AS retentionDays,
      policy.requests_per_minute AS requestsPerMinute, policy.max_pages AS maxPages,
      policy.review_notes AS reviewNotes, policy.reviewed_at AS reviewedAt,
      policy.approval_expires_at AS approvalExpiresAt, policy.robots_checked_at AS robotsCheckedAt,
      policy.robots_status AS robotsStatus, policy.robots_evidence_hash AS robotsEvidenceHash
    FROM source_access_policies policy
    JOIN source_configurations source ON source.id = policy.source_configuration_id
    WHERE source.id IN (${placeholders})
  `).all(...uniqueIds) as SourceRow[];
  if (!rows.length) return Object.fromEntries(uniqueIds.map((id) => [id, null]));

  const ensureCapability = client.prepare(`
    INSERT OR IGNORE INTO source_access_capabilities (
      policy_id, capability, allowed, uses_default, created_at, updated_at
    ) VALUES (?, ?, 0, 1, ?, ?)
  `);
  const checkedAt = nowIso();
  client.transaction(() => {
    for (const row of rows) {
      for (const capability of getSourceAdapter(row.kind).capabilities) {
        ensureCapability.run(row.id, capability, checkedAt, checkedAt);
      }
    }
  })();

  const policyIds = rows.map((row) => row.id);
  const capabilityPlaceholders = policyIds.map(() => '?').join(', ');
  const stored = client.prepare(`
    SELECT policy_id AS policyId, capability, allowed,
      uses_default AS usesDefault, permission_basis AS permissionBasis, evidence_url AS evidenceUrl
    FROM source_access_capabilities
    WHERE policy_id IN (${capabilityPlaceholders})
  `).all(...policyIds) as Array<CapabilityRow & { policyId: string }>;
  const capabilitiesByPolicy = new Map<string, CapabilityRow[]>();
  for (const item of stored) {
    const capabilities = capabilitiesByPolicy.get(item.policyId) ?? [];
    capabilities.push(item);
    capabilitiesByPolicy.set(item.policyId, capabilities);
  }
  const bySourceId = new Map(rows.map((row) => [
    row.sourceConfigurationId,
    mapSourceAccessPolicy(row, capabilitiesByPolicy.get(row.id) ?? [], defaults)
  ]));
  return Object.fromEntries(uniqueIds.map((id) => [id, bySourceId.get(id) ?? null]));
}


export interface PendingSourceAccessPolicyCandidate {
  id: string;
  displayName: string;
  kind: SourceKind;
  identifier: string;
  status: SourceAccessStatus;
}

export function listPendingSourceAccessPolicyCandidates(): PendingSourceAccessPolicyCandidate[] {
  const now = new Date().toISOString();
  const rows = getDatabase().sqlite.prepare(`
    SELECT s.id, s.display_name AS displayName, s.kind, s.identifier,
      CASE
        WHEN p.status = 'approved' AND p.approval_expires_at IS NOT NULL AND p.approval_expires_at <= ? THEN 'expired'
        ELSE p.status
      END AS status
    FROM source_configurations s
    INNER JOIN source_access_policies p ON p.source_configuration_id = s.id
    WHERE p.status <> 'approved'
      OR (p.approval_expires_at IS NOT NULL AND p.approval_expires_at <= ?)
    ORDER BY s.display_name COLLATE NOCASE, s.id
  `).all(now, now) as PendingSourceAccessPolicyCandidate[];
  return rows;
}

export function listSourceAccessPolicies(): SourceAccessPolicy[] {
  const sourceIds = (getDatabase().sqlite.prepare(
    "SELECT id FROM source_configurations WHERE kind NOT IN ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','smartrecruiters','workable','personio','jobicy','remoteok','adzuna','usajobs','careeronestop','jooble','himalayas') ORDER BY display_name"
  ).all() as Array<{ id: string }>).map((row) => row.id);
  const policies = getSourceAccessPolicies(sourceIds);
  return sourceIds.flatMap((id) => {
    const policy = policies[id];
    return policy ? [policy] : [];
  });
}

export function saveSourceAccessPolicy(
  sourceConfigurationId: string,
  input: SourceAccessPolicyInput
): SourceAccessPolicy {
  const client = getDatabase().sqlite;
  const source = client.prepare('SELECT kind FROM source_configurations WHERE id = ?')
    .get(sourceConfigurationId) as { kind: SourceKind } | undefined;
  if (!source) throw new Error('Source configuration was not found.');
  const adapter = getSourceAdapter(source.kind);
  const supported = new Set<SourceCapability>(adapter.capabilities);
  const requested = new Map(input.capabilities.map((item) => [item.capability, item]));
  if (input.capabilities.some((item) => !supported.has(item.capability))) {
    throw new Error('The source adapter does not support one or more requested capabilities.');
  }
  const defaults = getSourceAccessDefaults();
  const effectiveGrants = adapter.capabilities.flatMap((capability) => {
    const item = requested.get(capability);
    const allowed = item?.usesDefault ? defaults[capability] : item?.allowed === true;
    if (input.status !== 'approved' || !allowed) return [];
    if (!item?.permissionBasis) throw new Error('Every approved capability requires a permission basis.');
    const evidence = item.evidenceUrl ?? input.evidenceUrl ?? input.termsUrl;
    if (!evidence || !isHttpsUrl(evidence)) throw new Error('Every approved capability requires HTTPS permission evidence.');
    return [capability];
  });
  if (effectiveGrants.length > 0 && !input.evidenceUrl && !input.termsUrl) {
    throw new Error('Provide source documentation or terms evidence before approving capabilities.');
  }
  if (input.evidenceUrl && !isHttpsUrl(input.evidenceUrl)) throw new Error('Evidence URL must use HTTPS.');
  if (input.termsUrl && !isHttpsUrl(input.termsUrl)) throw new Error('Terms URL must use HTTPS.');

  ensureSourceAccessPolicy(sourceConfigurationId, source.kind);
  const policy = readSourceRow(sourceConfigurationId);
  if (!policy) throw new Error('Source access policy was not found.');
  const time = nowIso();
  const requestedExpiry = input.approvalExpiresAt ? Date.parse(input.approvalExpiresAt) : NaN;
  const approvalExpiresAt = input.status === 'approved'
    ? new Date(Number.isFinite(requestedExpiry) ? requestedExpiry : Date.now() + 90 * 86400000).toISOString()
    : null;
  if (approvalExpiresAt && (Date.parse(approvalExpiresAt) <= Date.now() || Date.parse(approvalExpiresAt) > Date.now() + 730 * 86400000)) {
    throw new Error('Approval expiration must be in the future and no more than two years away.');
  }
  client.transaction(() => {
    client.prepare(`
      UPDATE source_access_policies SET status = ?, evidence_url = ?, terms_url = ?,
        attribution_text = ?, retention_days = ?, requests_per_minute = ?, max_pages = ?,
        review_notes = ?, reviewed_at = ?, approval_expires_at = ?, updated_at = ? WHERE id = ?
    `).run(
      input.status, input.evidenceUrl, input.termsUrl, input.attributionText,
      input.retentionDays, input.requestsPerMinute, input.maxPages, input.reviewNotes,
      input.status === 'approved' ? time : null, approvalExpiresAt, time, policy.id
    );
    const upsertCapability = client.prepare(`
      INSERT INTO source_access_capabilities (
        policy_id, capability, allowed, uses_default, permission_basis, evidence_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(policy_id, capability) DO UPDATE SET
        allowed = excluded.allowed, uses_default = excluded.uses_default,
        permission_basis = excluded.permission_basis, evidence_url = excluded.evidence_url, updated_at = excluded.updated_at
    `);
    for (const capability of adapter.capabilities) {
      const item = requested.get(capability);
      const usesDefault = item?.usesDefault === true;
      const selected = usesDefault ? defaults[capability] : item?.allowed === true;
      const allowed = input.status === 'approved' && selected;
      upsertCapability.run(
        policy.id, capability, usesDefault ? 0 : allowed ? 1 : 0, usesDefault ? 1 : 0,
        input.status === 'approved' ? item?.permissionBasis ?? null : null,
        input.status === 'approved' ? item?.evidenceUrl ?? null : null,
        time, time
      );
    }
    client.prepare('INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(randomUUID(), 'source_access_policy.updated', 'source_access_policy', policy.id, time);
  })();
  if (source.kind === 'public_page') {
    client.prepare('UPDATE source_configurations SET enabled = 0, last_tested_at = NULL, last_test_error = NULL WHERE id = ?')
      .run(sourceConfigurationId);
  }
  const saved = getSourceAccessPolicy(sourceConfigurationId);
  if (!saved) throw new Error('Source access policy could not be saved.');
  return saved;
}

export function saveSourceCapabilityOverrides(
  sourceConfigurationId: string,
  capabilities: Array<{ capability: SourceJobCapability; usesDefault: boolean; allowed: boolean }>
): SourceAccessPolicy {
  const client = getDatabase().sqlite;
  const source = client.prepare('SELECT kind FROM source_configurations WHERE id = ?')
    .get(sourceConfigurationId) as { kind: SourceKind } | undefined;
  if (!source) throw new Error('Source configuration was not found.');
  if (requiresSourceAccessPolicy(source.kind)) {
    throw new Error('This source requires an evidence-backed access policy review.');
  }
  const adapter = getSourceAdapter(source.kind);
  const supported = new Set<SourceCapability>(adapter.capabilities);
  if (capabilities.some((item) => !supported.has(item.capability))) {
    throw new Error('The source adapter does not support one or more requested capabilities.');
  }
  if (new Set(capabilities.map((item) => item.capability)).size !== capabilities.length) {
    throw new Error('Source capabilities must be unique.');
  }
  if (capabilities.length !== adapter.capabilities.length) {
    throw new Error('Every supported source capability must have an explicit default or override.');
  }
  ensureSourceAccessPolicy(sourceConfigurationId, source.kind);
  const policy = readSourceRow(sourceConfigurationId);
  if (!policy) throw new Error('Source access policy was not found.');
  const time = nowIso();
  client.transaction(() => {
    const upsert = client.prepare(`
      INSERT INTO source_access_capabilities (
        policy_id, capability, allowed, uses_default, permission_basis, evidence_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(policy_id, capability) DO UPDATE SET
        allowed = excluded.allowed, uses_default = excluded.uses_default,
        permission_basis = excluded.permission_basis, evidence_url = excluded.evidence_url, updated_at = excluded.updated_at
    `);
    for (const item of capabilities) {
      const explicitlyAllowed = !item.usesDefault && item.allowed;
      upsert.run(
        policy.id,
        item.capability,
        explicitlyAllowed ? 1 : 0,
        item.usesDefault ? 1 : 0,
        explicitlyAllowed ? 'api_documentation' : null,
        explicitlyAllowed ? adapter.documentationUrl : null,
        time,
        time
      );
    }
    client.prepare('INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(randomUUID(), 'source_access_overrides.updated', 'source_access_policy', policy.id, time);
  })();
  const saved = getSourceAccessPolicy(sourceConfigurationId);
  if (!saved) throw new Error('Source permissions could not be saved.');
  return saved;
}

export function consumeSourceRequestBudget(sourceConfigurationId: string, requestsPerMinute: number, now = Date.now()): boolean {
  const client = getDatabase().sqlite;
  const cutoff = new Date(now - 60_000).toISOString();
  const requestedAt = new Date(now).toISOString();
  const source = client.prepare('SELECT kind FROM source_configurations WHERE id = ?').get(sourceConfigurationId) as { kind: SourceKind } | undefined;
  if (!source) return false;
  const adapterLimit = getSourceAdapter(source.kind).defaultRequestsPerMinute;
  const limit = sourceRequestBudgetLimit(sourceConfigurationId, requestsPerMinute, adapterLimit);
  return client.transaction(() => {
    client.prepare('DELETE FROM source_request_events WHERE requested_at <= ?').run(cutoff);
    const row = client.prepare('SELECT COUNT(*) AS count FROM source_request_events WHERE source_configuration_id = ? AND requested_at > ?')
      .get(sourceConfigurationId, cutoff) as { count: number };
    if (row.count >= limit) return false;
    client.prepare('INSERT INTO source_request_events (source_configuration_id, requested_at) VALUES (?, ?)')
      .run(sourceConfigurationId, requestedAt);
    return true;
  })();
}

export function isSourceCapabilityAllowed(sourceConfigurationId: string, capability: SourceCapability): boolean {
  const source = getDatabase().sqlite.prepare('SELECT kind FROM source_configurations WHERE id = ?').get(sourceConfigurationId) as { kind: SourceKind } | undefined;
  const policy = getSourceAccessPolicy(sourceConfigurationId);
  if (!source || !policy) return false;
  const item = policy.capabilities.find((candidate) => candidate.capability === capability);
  if (!item?.allowed) return false;
  if (!requiresSourceAccessPolicy(source.kind)) return policy.status !== 'revoked' && policy.status !== 'restricted' && policy.status !== 'expired';
  return policy.status === 'approved' && Boolean(item.permissionBasis && (item.evidenceUrl || policy.evidenceUrl || policy.termsUrl));
}

export function assertSourceCapabilities(
  sourceConfigurationId: string,
  capabilities: readonly SourceCapability[]
): void {
  const denied = capabilities.filter((capability) => !isSourceCapabilityAllowed(sourceConfigurationId, capability));
  if (denied.length) throw new SourcePermissionError(denied);
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}


export function recordSourceRobotsEvidence(sourceConfigurationId: string, status: number | 'not_checked', body = ''): void {
  const now = nowIso();
  const hash = body ? createHash('sha256').update(body).digest('hex') : null;
  getDatabase().sqlite.prepare(`
    UPDATE source_access_policies
    SET robots_checked_at = ?, robots_status = ?, robots_evidence_hash = ?, updated_at = ?
    WHERE source_configuration_id = ?
  `).run(now, String(status), hash, now, sourceConfigurationId);
}
