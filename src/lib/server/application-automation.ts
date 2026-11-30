import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG, parseStoredApplicationAdapterMappingConfig, resolveConfiguredEmployerApplicationLandingUrl, type ApplicationAdapterMappingConfig } from '../application-adapter-config.js';
import { normalizePublicHttpsUrl } from '../application-platforms.js';
import { resolveEmployerApplicationLandingUrl, APPLICATION_ADAPTER_CAPABILITIES, APPLICATION_ADAPTER_IDS, APPLICATION_ADAPTER_REGISTRY, DEFAULT_APPLICATION_ADAPTER_CAPABILITIES, isApplicationAdapterHost, resolveApplicationAdapterUrlFromCandidates, isApplicationAdapterCapabilitySupported, getApplicationAdapterMaturity, type ApplicationAdapterDefinition, type ApplicationAdapterId } from '../application-adapters.js';
import { getDatabase } from './db/index.js';
import { createUserNotification } from './notifications.js';
import { createApplicationSubmissionConfirmationSnapshot, createResolvedApplicationSubmissionConfirmationSnapshot } from './application-submission-snapshots.js';
import { decryptVaultArtifact, encryptVaultArtifact, isVaultUnlocked } from './vault.js';
import { getDefaultApplicationFollowUpAt } from './application-workflow-preferences.js';
import { captureAppliedResumeVariant } from './application-outcome-snapshot.js';

export const APPLICATION_CAPABILITIES = APPLICATION_ADAPTER_CAPABILITIES;
export type ApplicationCapability = typeof APPLICATION_CAPABILITIES[number];
export type ApplicationSessionMode = 'prepare';
export type ApplicationPlatformAdapter = ApplicationAdapterDefinition;
export const APPLICATION_PLATFORM_ADAPTERS = APPLICATION_ADAPTER_REGISTRY;



export interface ApplicationAdapter {
  id: string;
  platformId: string;
  maturity: 'recognized-only' | 'generic-manual' | 'provider-specialized';
  employerName: string;
  host: string;
  permissionStatus: 'unreviewed' | 'declared' | 'approved' | 'blocked';
  evidenceUrl: string | null;
  permissionNotes: string | null;
  allowedCapabilities: ApplicationCapability[];
  inheritsPermissionDefaults: boolean;
  maxDailySubmissions: number;
  maxConcurrency: number;
  reviewedAt: string | null;
  mappingConfig: ApplicationAdapterMappingConfig;
}

export interface ApplicationSessionItem {
  id: string;
  applicationId: string;
  title: string;
  employerName: string;
  host: string | null;
  adapterId: string | null;
  accountId: string | null;
  status: string;
  attempts: number;
  submissionResult: string | null;
  checkpointStep: number;
  checkpointAnswerHash: string | null;
  submittedAt: string | null;
  lastError: string | null;
  submissionHistory: Array<{
    id: string; status: string; approvedAt: string; startedAt: string | null; completedAt: string | null; error: string | null;
    documents: Array<{
      documentExportId: string | null; documentType: 'resume_tailoring' | 'cover_letter' | 'uploaded_resume' | null;
      documentId: string | null; documentVersion: number | null; format: 'txt' | 'pdf' | 'docx' | null;
      filename: string; fieldLabel: string; contentType: string; byteLength: number; fileSha256: string | null;
      required: boolean; evidenceSource: 'maxer_upload_verified' | 'matched_export' | 'employer_file_input'; recordedAt: string;
    }>;
  }>
  emailEvidence: Array<{ senderDomain: string; subject: string; messageDate: string; matchedSignals: string[] }>;
}

export type ApplicationPauseReasonCode =
  | 'user_paused'
  | 'verification_required'
  | 'browser_interrupted'
  | 'uncertain_submission'
  | 'user_input_required'
  | 'daily_quota_reached'
  | 'stopped_by_user'
  | 'manual_review_required';

export interface ApplicationSession {
  id: string;
  mode: ApplicationSessionMode;
  status: string;
  maxConcurrency: number;
  dailyQuota: number;
  pauseReason: string | null;
  pauseReasonCode: ApplicationPauseReasonCode | null;
  createdAt: string;
  updatedAt: string;
  items: ApplicationSessionItem[];
}

function now(): string { return new Date().toISOString(); }
function audit(event: string, entityType: string, entityId: string): void {
  getDatabase().sqlite.prepare('INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), event, entityType, entityId, now());
}
function normalizedHost(value: string): string {
  const host = value.trim().toLowerCase();
  if (host.length > 253 || host.endsWith('.') || !/^[a-z0-9.-]+$/.test(host) || host.includes('..')) throw new Error('Enter an exact application host.');
  return host;
}

export const DEFAULT_APPLICATION_PERMISSION_DEFAULTS: ApplicationCapability[] = [...DEFAULT_APPLICATION_ADAPTER_CAPABILITIES];

export function getApplicationPermissionDefaults(): ApplicationCapability[] {
  const row = getDatabase().sqlite.prepare(
    'SELECT application_permission_defaults_json AS defaults FROM preferences WHERE id = 1'
  ).get() as { defaults: string } | undefined;
  if (!row) return [...DEFAULT_APPLICATION_PERMISSION_DEFAULTS];
  try {
    const parsed: unknown = JSON.parse(row.defaults);
    if (!Array.isArray(parsed) || parsed.some((capability) => typeof capability !== 'string' || !(APPLICATION_CAPABILITIES as readonly string[]).includes(capability))) {
      return [...DEFAULT_APPLICATION_PERMISSION_DEFAULTS];
    }
    return [...new Set(parsed as ApplicationCapability[])];
  } catch {
    return [...DEFAULT_APPLICATION_PERMISSION_DEFAULTS];
  }
}

export function saveApplicationPermissionDefaults(capabilities: ApplicationCapability[]): ApplicationCapability[] {
  if (!Array.isArray(capabilities) || capabilities.some((capability) => !(APPLICATION_CAPABILITIES as readonly string[]).includes(capability))) {
    throw new Error('Choose only supported employer permission defaults.');
  }
  const unique = [...new Set(capabilities)];
  if (unique.length !== capabilities.length) throw new Error('Employer permission defaults must be unique.');
  const client = getDatabase().sqlite;
  const timestamp = now();
  client.transaction(() => {
    client.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(timestamp, timestamp);
    client.prepare('UPDATE preferences SET application_permission_defaults_json = ?, updated_at = ? WHERE id = 1')
      .run(JSON.stringify(unique), timestamp);
    client.prepare('UPDATE application_adapters SET allowed_capabilities_json = ?, updated_at = ? WHERE inherits_permission_defaults = 1')
      .run(JSON.stringify(unique), timestamp);
    audit('application_permission_defaults.updated', 'application_permission_defaults', 'workspace');
  })();
  return getApplicationPermissionDefaults();
}

function mapApplicationAdapterRow(row: Record<string, unknown>, defaults: readonly ApplicationCapability[]): ApplicationAdapter {
  const inheritsPermissionDefaults = Number(row.inherits_permission_defaults) === 1;
  return {
    id: String(row.id),
    platformId: String(row.platform_id),
    maturity: getApplicationAdapterMaturity(String(row.platform_id) as ApplicationAdapterId),
    employerName: String(row.employer_name),
    host: String(row.host),
    permissionStatus: row.permission_status as ApplicationAdapter['permissionStatus'],
    evidenceUrl: row.evidence_url === null ? null : String(row.evidence_url),
    permissionNotes: row.permission_notes === null ? null : String(row.permission_notes),
    allowedCapabilities: inheritsPermissionDefaults
      ? [...defaults]
      : JSON.parse(String(row.allowed_capabilities_json)) as ApplicationCapability[],
    inheritsPermissionDefaults,
    maxDailySubmissions: Number(row.max_daily_submissions),
    maxConcurrency: Number(row.max_concurrency),
    reviewedAt: row.reviewed_at === null ? null : String(row.reviewed_at),
    mappingConfig: parseStoredApplicationAdapterMappingConfig(row.mapping_config_json)
  };
}

export function listApplicationAdapters(): ApplicationAdapter[] {
  const rows = getDatabase().sqlite.prepare('SELECT * FROM application_adapters ORDER BY employer_name COLLATE NOCASE, host').all() as Array<Record<string, unknown>>;
  const defaults = getApplicationPermissionDefaults();
  return rows.map((row) => mapApplicationAdapterRow(row, defaults));
}

export function saveApplicationAdapter(input: {
  platformId: string; employerName: string; host: string; evidenceUrl?: string | null;
  permissionNotes?: string | null; capabilities: ApplicationCapability[]; permissionConfirmed: boolean;
  inheritPermissionDefaults?: boolean | undefined;
  maxDailySubmissions?: number; maxConcurrency?: number; id?: string;
  mappingConfig?: ApplicationAdapterMappingConfig;
}): ApplicationAdapter {
  if (!APPLICATION_ADAPTER_IDS.includes(input.platformId as (typeof APPLICATION_ADAPTER_IDS)[number])) throw new Error('Choose a supported application platform.');
  const host = normalizedHost(input.host);
  if (!isApplicationAdapterHost(host, input.platformId)) throw new Error('The host does not match the selected application platform.');
  const employerName = input.employerName.trim();
  if (!employerName || employerName.length > 160) throw new Error('Enter an employer name between 1 and 160 characters.');
  const capabilities = [...new Set(input.capabilities)];
  if (capabilities.some((capability) => !(APPLICATION_CAPABILITIES as readonly string[]).includes(capability))) throw new Error('Unsupported application capability.');
  const evidenceUrl = input.evidenceUrl?.trim() || null;
  if (evidenceUrl && !normalizePublicHttpsUrl(evidenceUrl)) {
    throw new Error('Permission evidence must use a public HTTPS URL.');
  }
  const concurrency = Math.max(1, Math.min(2, Math.trunc(input.maxConcurrency ?? 1)));
  const quota = Math.max(1, Math.min(25, Math.trunc(input.maxDailySubmissions ?? 3)));
  const client = getDatabase().sqlite;
  const existing = input.id
    ? client.prepare('SELECT id, platform_id, host, employer_name, permission_status, inherits_permission_defaults, mapping_config_json FROM application_adapters WHERE id = ?').get(input.id) as { id: string; platform_id: string; host: string; employer_name: string; permission_status: ApplicationAdapter['permissionStatus']; inherits_permission_defaults: number; mapping_config_json: string } | undefined
    : client.prepare('SELECT id, platform_id, host, employer_name, permission_status, inherits_permission_defaults, mapping_config_json FROM application_adapters WHERE platform_id = ? AND host = ? AND employer_name = ?').get(input.platformId, host, employerName) as { id: string; platform_id: string; host: string; employer_name: string; permission_status: ApplicationAdapter['permissionStatus']; inherits_permission_defaults: number; mapping_config_json: string } | undefined;
  const mappingConfig = input.mappingConfig ?? (existing ? parseStoredApplicationAdapterMappingConfig(existing.mapping_config_json) : DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG);
  const mappingConfigJson = JSON.stringify(mappingConfig);
  if (mappingConfigJson.length > 32_000) throw new Error('Employer mapping configuration exceeds its storage limit.');
  const inheritsPermissionDefaults = input.inheritPermissionDefaults ?? (existing ? existing.inherits_permission_defaults === 1 : true);
  const effectiveCapabilities = inheritsPermissionDefaults ? getApplicationPermissionDefaults() : capabilities;
  const status = existing?.permission_status === 'blocked'
    ? 'blocked'
    : existing?.permission_status === 'approved' && !input.permissionConfirmed
      ? 'approved'
      : input.permissionConfirmed && evidenceUrl && input.permissionNotes?.trim() ? 'approved' : 'declared';
  if (input.id && !existing) throw new Error('The employer permission record no longer exists. Refresh the page and try again.');
  if (input.id && existing && (existing.platform_id !== input.platformId || existing.host !== host || existing.employer_name !== employerName)) {
    throw new Error('An existing permission record cannot be moved to another platform, employer, or host. Create a separate record for a different board.');
  }
  const duplicate = client.prepare('SELECT id FROM application_adapters WHERE platform_id = ? AND host = ? AND employer_name = ? AND id != ?').get(input.platformId, host, employerName, input.id ?? existing?.id ?? '') as { id: string } | undefined;
  if (duplicate) throw new Error('Another permission record already uses this employer and application host.');
  const id = existing?.id ?? randomUUID();
  const timestamp = now();
  const values = [input.platformId, employerName, host, status, evidenceUrl, input.permissionNotes?.trim().slice(0, 2000) || null, mappingConfigJson, JSON.stringify(effectiveCapabilities), inheritsPermissionDefaults ? 1 : 0, quota, concurrency, status === 'approved' ? timestamp : null, timestamp];
  if (input.id) {
    client.prepare('UPDATE application_adapters SET platform_id = ?, employer_name = ?, host = ?, permission_status = ?, evidence_url = ?, permission_notes = ?, mapping_config_json = ?, allowed_capabilities_json = ?, inherits_permission_defaults = ?, max_daily_submissions = ?, max_concurrency = ?, reviewed_at = ?, updated_at = ? WHERE id = ?')
      .run(...values, id);
  } else {
    client.prepare(
      'INSERT INTO application_adapters (id, platform_id, employer_name, host, permission_status, evidence_url, permission_notes, mapping_config_json, allowed_capabilities_json, inherits_permission_defaults, max_daily_submissions, max_concurrency, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(platform_id, host, employer_name) DO UPDATE SET permission_status = excluded.permission_status, evidence_url = excluded.evidence_url, permission_notes = excluded.permission_notes, mapping_config_json = excluded.mapping_config_json, allowed_capabilities_json = excluded.allowed_capabilities_json, inherits_permission_defaults = excluded.inherits_permission_defaults, max_daily_submissions = excluded.max_daily_submissions, max_concurrency = excluded.max_concurrency, reviewed_at = excluded.reviewed_at, updated_at = excluded.updated_at'
    ).run(id, input.platformId, employerName, host, status, evidenceUrl, input.permissionNotes?.trim().slice(0, 2000) || null, mappingConfigJson, JSON.stringify(effectiveCapabilities), inheritsPermissionDefaults ? 1 : 0, quota, concurrency, status === 'approved' ? timestamp : null, timestamp, timestamp);
  }
  audit('application_adapter_permission_updated', 'application_adapter', id);
  const result = listApplicationAdapters().find((item) => item.id === id);
  if (!result) throw new Error('The application adapter could not be loaded.');
  return result;
}

interface ResolvedApplicationTarget {
  host: string | null;
  platformId: string | null;
  employerName: string;
  title: string;
}

interface ResolvedApplicationCacheEntry {
  signature: string;
  target: ResolvedApplicationTarget;
}

const resolvedApplicationCache = new Map<string, ResolvedApplicationCacheEntry>();
const MAX_RESOLVED_APPLICATION_CACHE = 500;

function resolveApplication(applicationId: string): ResolvedApplicationTarget {
  const client = getDatabase().sqlite;
  const row = client.prepare(
    'SELECT a.job_posting_id AS jobId, a.browser_application_url AS browserApplicationUrl, j.employer_name AS employerName, j.title, j.manual_url AS manualUrl, a.updated_at AS applicationUpdatedAt, j.last_seen_at AS jobUpdatedAt, (SELECT MAX(retrieved_at) FROM job_source_records WHERE job_posting_id = a.job_posting_id) AS sourceRecordsUpdatedAt, (SELECT MAX(retrieved_at) FROM custom_feed_job_records WHERE job_posting_id = a.job_posting_id) AS customRecordsUpdatedAt, (SELECT MAX(last_synced_at) FROM federated_job_records WHERE job_posting_id = a.job_posting_id) AS federatedRecordsUpdatedAt FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.id = ?'
  ).get(applicationId) as {
    jobId: string;
    browserApplicationUrl: string | null;
    employerName: string;
    title: string;
    manualUrl: string | null;
    applicationUpdatedAt: string;
    jobUpdatedAt: string;
    sourceRecordsUpdatedAt: string | null;
    customRecordsUpdatedAt: string | null;
    federatedRecordsUpdatedAt: string | null;
  } | undefined;
  if (!row) throw new Error('An application in the session no longer exists.');

  const signature = [
    row.applicationUpdatedAt,
    row.jobUpdatedAt,
    row.sourceRecordsUpdatedAt ?? '',
    row.customRecordsUpdatedAt ?? '',
    row.federatedRecordsUpdatedAt ?? ''
  ].join('\u0000');
  const cached = resolvedApplicationCache.get(applicationId);
  if (cached?.signature === signature) return cached.target;

  const sourceRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM job_source_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const customFeedRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM custom_feed_job_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const federatedRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM federated_job_records WHERE job_posting_id = ? ORDER BY last_synced_at DESC, origin_node_id, remote_job_id'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const applyCandidates = [
    row.browserApplicationUrl,
    ...sourceRecords.map((record) => record.applyUrl),
    ...customFeedRecords.map((record) => record.applyUrl),
    ...federatedRecords.map((record) => record.applyUrl)
  ];
  const candidates = [
    ...applyCandidates,
    ...sourceRecords.map((record) => record.sourceUrl),
    ...customFeedRecords.map((record) => record.sourceUrl),
    ...federatedRecords.map((record) => record.sourceUrl),
    row.manualUrl
  ];
  const employerMappings = client.prepare('SELECT platform_id AS platformId, host, mapping_config_json AS mappingConfig FROM application_adapters WHERE lower(employer_name) = lower(?)').all(row.employerName) as Array<{ platformId: string; host: string; mappingConfig: string }>;
  const resolveEmployerLanding = (candidate: string | null): string | null => {
    if (!candidate) return null;
    for (const mapping of employerMappings) {
      const config = parseStoredApplicationAdapterMappingConfig(mapping.mappingConfig);
      let sourceHost = '';
      try { sourceHost = new URL(candidate).hostname; } catch { continue; }
      const resolved = resolveConfiguredEmployerApplicationLandingUrl({ sourceUrl: candidate, sourceHost, targetHost: mapping.host, config, isAllowedTargetHost: (host) => isApplicationAdapterHost(host, mapping.platformId) });
      if (resolved) return resolved;
    }
    return resolveEmployerApplicationLandingUrl(candidate);
  };
  const normalizedCandidates = candidates.map((candidate) => resolveEmployerLanding(candidate) ?? candidate);
  const normalizedCustomCandidates = [...applyCandidates, row.manualUrl]
    .map((candidate) => resolveEmployerLanding(candidate) ?? candidate);
  const resolved = resolveApplicationAdapterUrlFromCandidates(normalizedCandidates, false) ??
    resolveApplicationAdapterUrlFromCandidates(normalizedCustomCandidates);
  const target: ResolvedApplicationTarget = {
    host: resolved?.host ?? null,
    platformId: resolved?.adapter.id ?? null,
    employerName: row.employerName,
    title: row.title
  };
  resolvedApplicationCache.delete(applicationId);
  resolvedApplicationCache.set(applicationId, { signature, target });
  while (resolvedApplicationCache.size > MAX_RESOLVED_APPLICATION_CACHE) {
    const oldest = resolvedApplicationCache.keys().next().value;
    if (oldest === undefined) break;
    resolvedApplicationCache.delete(oldest);
  }
  return target;
}

function adapterForApplication(
  applicationId: string,
  target = resolveApplication(applicationId)
): ApplicationAdapter | null {
  if (!target.host || !target.platformId) return null;
  const row = getDatabase().sqlite.prepare(
    'SELECT * FROM application_adapters WHERE platform_id = ? AND host = ? AND lower(employer_name) = lower(?)'
  ).get(target.platformId, target.host, target.employerName) as Record<string, unknown> | undefined;
  return row ? mapApplicationAdapterRow(row, getApplicationPermissionDefaults()) : null;
}

function ensureApplicationAdapter(target: ResolvedApplicationTarget): ApplicationAdapter | null {
  if (!target.host || !target.platformId) return null;
  return adapterForApplication('', target) ?? saveApplicationAdapter({
    platformId: target.platformId,
    employerName: target.employerName,
    host: target.host,
    capabilities: getApplicationPermissionDefaults(),
    inheritPermissionDefaults: true,
    permissionConfirmed: false
  });
}

export function createApplicationSession(input: {
  applicationIds: string[]; mode: ApplicationSessionMode; accountByApplication?: Record<string, string>;
  maxConcurrency?: number; dailyQuota?: number;
}): ApplicationSession {
  const ids = [...new Set(input.applicationIds)];
  if (ids.length < 1 || ids.length > 50) throw new Error('Select between 1 and 50 applications.');
  if (input.mode !== 'prepare') throw new Error('Only user-controlled prepare/review sessions are supported.');
  const client = getDatabase().sqlite;
  const targets = ids.map((applicationId) => {
    const target = resolveApplication(applicationId);
    const accountId = input.accountByApplication?.[applicationId] ?? null;

    if (accountId) {
      const account = client.prepare('SELECT platform_id FROM connected_accounts WHERE id = ?').get(accountId) as { platform_id: string } | undefined;
      if (!account || (target.platformId && account.platform_id !== target.platformId)) throw new Error('Choose a connected account matching the application platform.');
    }
    const active = client.prepare("SELECT 1 FROM application_session_items WHERE application_id = ? AND status IN ('queued','preparing','ready','awaiting_approval','submitting','needs_user','paused') LIMIT 1").get(applicationId);
    if (active) throw new Error('This application is already present in an active or paused queue.');
    const adapter = ensureApplicationAdapter(target);
    return { applicationId, target, adapter, accountId };
  });
  const id = randomUUID();
  const timestamp = now();
  const concurrency = Math.max(1, Math.min(2, Math.trunc(input.maxConcurrency ?? 1)));
  const quota = Math.max(1, Math.min(25, Math.trunc(input.dailyQuota ?? 3)));
  client.transaction(() => {
    client.prepare('INSERT INTO application_sessions (id, mode, status, max_concurrency, daily_quota, automatic_consent_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, 'prepare', 'queued', concurrency, quota, null, timestamp, timestamp);
    const insert = client.prepare('INSERT INTO application_session_items (id, session_id, application_id, adapter_id, account_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const item of targets) insert.run(randomUUID(), id, item.applicationId, item.adapter?.id ?? null, item.accountId, 'queued', timestamp, timestamp);
  })();
  audit('application_session_created', 'application_session', id);
  const result = getApplicationSession(id);
  if (!result) throw new Error('The application session could not be loaded.');
  return result;
}

export function getApplicationSession(id: string): ApplicationSession | null {
  const client = getDatabase().sqlite;
  const session = client.prepare('SELECT * FROM application_sessions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!session) return null;
  const rows = client.prepare(
    'SELECT i.id, i.application_id AS applicationId, j.title, j.employer_name AS employerName, i.adapter_id AS adapterId, i.account_id AS accountId, i.status, i.attempts, i.submission_result AS submissionResult, i.checkpoint_step AS checkpointStep, i.checkpoint_answer_hash AS checkpointAnswerHash, i.submitted_at AS submittedAt, i.last_error AS lastError FROM application_session_items i JOIN applications a ON a.id = i.application_id JOIN job_postings j ON j.id = a.job_posting_id WHERE i.session_id = ? ORDER BY i.created_at, i.id'
  ).all(id) as Array<Record<string, unknown>>;
  const readSubmissionHistory = client.prepare('SELECT id, status, approved_at AS approvedAt, started_at AS startedAt, completed_at AS completedAt, error FROM application_submission_runs WHERE session_item_id = ? ORDER BY created_at DESC LIMIT 10');
  const readSubmissionDocuments = client.prepare('SELECT document_export_id AS documentExportId, document_type AS documentType, document_id AS documentId, document_version AS documentVersion, format, filename, field_label AS fieldLabel, content_type AS contentType, byte_length AS byteLength, file_sha256 AS fileSha256, required, evidence_source AS evidenceSource, recorded_at AS recordedAt FROM application_submission_documents WHERE submission_run_id = ? ORDER BY field_label, filename');
  const readEmailEvidence = client.prepare(
    "SELECT e.sender_domain AS senderDomain, e.subject, e.message_date AS messageDate, e.matched_signals_json AS matchedSignalsJson FROM application_submission_email_evidence e JOIN application_submission_runs r ON r.id = e.submission_run_id WHERE r.session_item_id = ? AND r.status = 'uncertain' ORDER BY e.message_date DESC LIMIT 3"
  );
  return {
    id, mode: session.mode as ApplicationSessionMode, status: String(session.status),
    maxConcurrency: Number(session.max_concurrency), dailyQuota: Number(session.daily_quota),
    pauseReason: session.pause_reason === null ? null : String(session.pause_reason),
    pauseReasonCode: session.pause_reason_code === null ? null : session.pause_reason_code as ApplicationPauseReasonCode,
    createdAt: String(session.created_at), updatedAt: String(session.updated_at),
    items: rows.map((row) => {
      const host = resolveApplication(String(row.applicationId)).host;
      return {
        id: String(row.id), applicationId: String(row.applicationId), title: String(row.title),
        employerName: String(row.employerName), host, adapterId: row.adapterId ? String(row.adapterId) : null,
        accountId: row.accountId ? String(row.accountId) : null, status: String(row.status),
        attempts: Number(row.attempts), submissionResult: row.submissionResult ? String(row.submissionResult) : null,
        checkpointStep: Math.max(0, Number(row.checkpointStep) || 0),
        checkpointAnswerHash: row.checkpointAnswerHash ? String(row.checkpointAnswerHash) : null,
        submittedAt: row.submittedAt ? String(row.submittedAt) : null,
        lastError: row.lastError ? String(row.lastError) : null,
        submissionHistory: (readSubmissionHistory.all(String(row.id)) as Array<{
          id: string; status: string; approvedAt: string; startedAt: string | null; completedAt: string | null; error: string | null;
        }>).map((entry) => ({
          ...entry,
          documents: (readSubmissionDocuments.all(entry.id) as ApplicationSessionItem['submissionHistory'][number]['documents']).map((document) => ({
            ...document, required: Boolean(document.required)
          }))
        })),
        emailEvidence: (readEmailEvidence.all(String(row.id)) as Array<{
          senderDomain: string; subject: string; messageDate: string; matchedSignalsJson: string
        }>).map((evidence) => {
          let matchedSignals: string[] = [];
          try {
            const parsed: unknown = JSON.parse(evidence.matchedSignalsJson);
            if (Array.isArray(parsed)) matchedSignals = parsed.filter((value): value is string =>
              typeof value === 'string' && ['confirmation_language', 'employer_name_match', 'job_title_match', 'message_after_submission_attempt'].includes(value)
            );
          } catch { /* Ignore malformed supplemental evidence. */ }
          return {
            senderDomain: evidence.senderDomain,
            subject: evidence.subject,
            messageDate: evidence.messageDate,
            matchedSignals
          };
        })
      };
    })
  };
}

export function listApplicationSessions(): ApplicationSession[] {
  const ids = getDatabase().sqlite.prepare('SELECT id FROM application_sessions ORDER BY created_at DESC LIMIT 50').all() as Array<{ id: string }>;
  return ids.map((row) => getApplicationSession(row.id)).filter((value): value is ApplicationSession => value !== null);
}

export function setApplicationSessionState(id: string, action: 'pause' | 'resume' | 'stop'): ApplicationSession {
  const client = getDatabase().sqlite;
  const session = client.prepare('SELECT status, pause_reason AS pauseReason, pause_reason_code AS pauseReasonCode FROM application_sessions WHERE id = ?').get(id) as { status: string; pauseReason: string | null; pauseReasonCode: ApplicationPauseReasonCode | null } | undefined;
  if (!session) throw new Error('Application session was not found.');
  if (action !== 'stop') {
    const verification = client.prepare(
      "SELECT 1 FROM application_session_items i WHERE i.session_id = ? AND i.last_error LIKE 'Verification required:%' AND NOT EXISTS (SELECT 1 FROM browser_assistance_sessions b WHERE b.application_id = i.application_id AND b.state = 'running') LIMIT 1"
    ).get(id);
    if (verification) throw new Error('Complete the employer verification in Applications before changing or resuming this queue.');
    const interrupted = client.prepare(
      "SELECT 1 FROM application_session_items i WHERE i.session_id = ? AND i.last_error LIKE 'Browser interrupted:%' AND NOT EXISTS (SELECT 1 FROM browser_assistance_sessions b WHERE b.application_id = i.application_id AND b.state = 'running') LIMIT 1"
    ).get(id);
    if (interrupted) throw new Error('Restore each interrupted browser in Applications and review its employer page before resuming this queue.');
  }
  if (action === 'pause') {
    client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = 'Paused by user', pause_reason_code = 'user_paused', updated_at = ? WHERE id = ?").run(now(), id);
    client.prepare("UPDATE application_session_items SET status = 'paused', updated_at = ? WHERE session_id = ? AND status IN ('queued','preparing','ready','awaiting_approval')").run(now(), id);
  }
  if (action === 'resume') {
    if (!['paused','queued','running'].includes(session.status)) throw new Error('This application session cannot be resumed.');
    if (session.pauseReasonCode === 'verification_required' || session.pauseReason?.startsWith('Verification required:')) {
      throw new Error('Complete the employer verification in Applications, then resume the browser session there.');
    }
    if (session.pauseReasonCode === 'browser_interrupted' || session.pauseReason?.startsWith('Browser interrupted:')) {
      const unrecovered = client.prepare(
        "SELECT 1 FROM application_session_items i WHERE i.session_id = ? AND i.status = 'paused' AND i.last_error LIKE 'Browser interrupted:%' AND NOT EXISTS (SELECT 1 FROM browser_assistance_sessions b WHERE b.application_id = i.application_id AND b.state = 'running') LIMIT 1"
      ).get(id);
      if (unrecovered) throw new Error('Restore each interrupted browser in Applications and review its employer page before resuming this queue.');
    }
    const unresolved = client.prepare("SELECT 1 FROM application_session_items WHERE session_id = ? AND status = 'needs_user' LIMIT 1").get(id);
    if (unresolved) throw new Error('Resolve the uncertain application outcome before resuming this session.');
    client.prepare("UPDATE application_sessions SET status = 'queued', pause_reason = NULL, pause_reason_code = NULL, updated_at = ? WHERE id = ?").run(now(), id);
    client.prepare("UPDATE application_session_items SET status = 'queued', last_error = NULL, updated_at = ? WHERE session_id = ? AND status = 'paused'").run(now(), id);
  }
  if (action === 'stop') {
    client.prepare("UPDATE application_sessions SET status = 'stopped', pause_reason = 'Stopped by user', pause_reason_code = 'stopped_by_user', updated_at = ?, completed_at = ? WHERE id = ?").run(now(), now(), id);
    client.prepare("UPDATE application_session_items SET status = 'blocked', last_error = 'Cancelled when the session was stopped by the user', updated_at = ? WHERE session_id = ? AND status IN ('queued','preparing','ready','awaiting_approval','paused')").run(now(), id);
  }
  audit('application_session_' + action, 'application_session', id);
  const result = getApplicationSession(id);
  if (!result) throw new Error('Application session was not found.');
  return result;
}


export function pauseApplicationSessionsForVerification(applicationId: string, message: string): void {
  const client = getDatabase().sqlite;
  const timestamp = now();
  const reason = 'Verification required: ' + message.replace(/\s+/g, ' ').slice(0, 400);
  const ids = client.prepare(
    "SELECT DISTINCT session_id AS id FROM application_session_items WHERE application_id = ? AND status IN ('queued','preparing','ready','awaiting_approval')"
  ).all(applicationId) as Array<{ id: string }>;
  client.transaction(() => {
    for (const { id } of ids) {
      client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = ?, pause_reason_code = 'verification_required', updated_at = ? WHERE id = ?")
        .run(reason, timestamp, id);
      client.prepare("UPDATE application_session_items SET status = 'paused', updated_at = ? WHERE session_id = ? AND status IN ('queued','preparing','ready','awaiting_approval')")
        .run(timestamp, id);
      client.prepare("UPDATE application_session_items SET last_error = ? WHERE session_id = ? AND application_id = ? AND status = 'paused'")
        .run(reason, id, applicationId);
    }
  })();
  for (const { id } of ids) audit('application_session_verification_paused', 'application_session', id);
}

export function pauseApplicationSessionsForInterruption(applicationId: string, message: string): void {
  const client = getDatabase().sqlite;
  const timestamp = now();
  const reason = 'Browser interrupted: ' + message.replace(/\s+/g, ' ').slice(0, 400);
  const ids = client.prepare(
    "SELECT DISTINCT session_id AS id FROM application_session_items WHERE application_id = ? AND status IN ('queued','preparing','ready','awaiting_approval')"
  ).all(applicationId) as Array<{ id: string }>;
  client.transaction(() => {
    for (const { id } of ids) {
      client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = ?, pause_reason_code = 'browser_interrupted', updated_at = ? WHERE id = ?")
        .run(reason, timestamp, id);
      client.prepare("UPDATE application_session_items SET status = 'paused', updated_at = ? WHERE session_id = ? AND status IN ('queued','preparing','ready','awaiting_approval')")
        .run(timestamp, id);
      client.prepare("UPDATE application_session_items SET last_error = ? WHERE session_id = ? AND application_id = ? AND status = 'paused'")
        .run(reason, id, applicationId);
    }
  })();
}

export function resumeApplicationSessionsAfterVerification(applicationId: string): void {
  const client = getDatabase().sqlite;
  const timestamp = now();
  const ids = client.prepare(
    "SELECT DISTINCT s.id FROM application_sessions s JOIN application_session_items i ON i.session_id = s.id WHERE i.application_id = ? AND i.status = 'paused' AND i.last_error LIKE 'Verification required:%' AND s.status = 'paused' AND s.pause_reason LIKE 'Verification required:%'"
  ).all(applicationId) as Array<{ id: string }>;
  client.transaction(() => {
    for (const { id } of ids) {
      client.prepare("UPDATE application_sessions SET status = 'queued', pause_reason = NULL, pause_reason_code = NULL, completed_at = NULL, updated_at = ? WHERE id = ?")
        .run(timestamp, id);
      client.prepare("UPDATE application_session_items SET status = 'queued', last_error = NULL, updated_at = ? WHERE session_id = ? AND status = 'paused'")
        .run(timestamp, id);
    }
  })();
  for (const { id } of ids) audit('application_session_verification_cleared', 'application_session', id);
}

export function claimNextApplicationSessionItem(id: string, countAttempt = true): ApplicationSessionItem | null {
  const client = getDatabase().sqlite;
  return client.transaction(() => {
    const session = client.prepare('SELECT status, max_concurrency FROM application_sessions WHERE id = ?').get(id) as { status: string; max_concurrency: number } | undefined;
    if (!session || !['queued','running'].includes(session.status)) throw new Error('Resume this application session before processing its queue.');
    const active = client.prepare("SELECT COUNT(*) AS count FROM application_session_items WHERE session_id = ? AND status IN ('preparing','ready','awaiting_approval','submitting')").get(id) as { count: number };
    if (active.count >= session.max_concurrency) throw new Error('The session concurrency limit has been reached.');
    const quota = client.prepare("SELECT daily_quota FROM application_sessions WHERE id = ?").get(id) as { daily_quota: number };
    const submitted = client.prepare("SELECT COUNT(*) AS count FROM application_session_items WHERE session_id = ? AND julianday(submitted_at) >= julianday('now','-1 day')").get(id) as { count: number };
    if (submitted.count >= quota.daily_quota) {
      client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = 'Daily submission quota reached', pause_reason_code = 'daily_quota_reached', updated_at = ? WHERE id = ?").run(now(), id);
      return null;
    }
    const row = client.prepare(
      "SELECT i.id, i.application_id AS applicationId, i.adapter_id AS adapterId, i.account_id AS accountId, i.attempts FROM application_session_items i WHERE i.session_id = ? AND i.status = 'queued' ORDER BY i.created_at, i.id LIMIT 1"
    ).get(id) as { id: string; applicationId: string; adapterId: string | null; accountId: string | null; attempts: number } | undefined;
    if (!row) {
      client.prepare("UPDATE application_sessions SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM application_session_items WHERE session_id = ? AND status NOT IN ('submitted','blocked','failed'))").run(now(), now(), id, id);
      return null;
    }
    if (countAttempt && row.attempts >= 10) throw new Error('The retry limit has been reached.');
    const attempts = countAttempt ? row.attempts + 1 : row.attempts;
    const changed = client.prepare("UPDATE application_session_items SET status = 'preparing', attempts = ?, updated_at = ? WHERE id = ? AND status = 'queued'").run(attempts, now(), row.id).changes;
    if (!changed) return null;
    client.prepare("UPDATE application_sessions SET status = 'running', updated_at = ? WHERE id = ?").run(now(), id);
    const target = resolveApplication(row.applicationId);
    return {
      id: row.id, applicationId: row.applicationId, title: target.title, employerName: target.employerName,
      host: target.host, adapterId: row.adapterId, accountId: row.accountId, status: 'preparing', attempts,
      submissionResult: null, checkpointStep: 0, checkpointAnswerHash: null,
      submittedAt: null, lastError: null, submissionHistory: [], emailEvidence: []
    };
  }).immediate();
}

export function getApplicationSessionItemCheckpoint(id: string): { step: number; answerHash: string | null } | null {
  const row = getDatabase().sqlite.prepare(
    'SELECT checkpoint_step AS step, checkpoint_answer_hash AS answerHash FROM application_session_items WHERE id = ?'
  ).get(id) as { step: number; answerHash: string | null } | undefined;
  return row ? { step: Math.max(0, Number(row.step) || 0), answerHash: row.answerHash } : null;
}

export function updateApplicationSessionItemCheckpoint(id: string, step: number, answerHash: string | null): void {
  if (!Number.isSafeInteger(step) || step < 0 || step > 10_000 ||
      (answerHash !== null && !/^[a-f0-9]{64}$/.test(answerHash))) {
    throw new Error('Application form checkpoint is invalid.');
  }
  const changed = getDatabase().sqlite.prepare(
    "UPDATE application_session_items SET checkpoint_step = ?, checkpoint_answer_hash = ?, updated_at = ? WHERE id = ? AND status IN ('queued','preparing','ready','paused','needs_user','awaiting_approval')"
  ).run(step, answerHash, now(), id).changes;
  if (!changed) throw new Error('The application queue item cannot save a form checkpoint in its current state.');
}

export function updateApplicationSessionItem(id: string, status: 'ready' | 'awaiting_approval' | 'needs_user' | 'blocked' | 'failed', message?: string): void {
  const client = getDatabase().sqlite;
  const row = client.prepare('SELECT session_id, application_id FROM application_session_items WHERE id = ?').get(id) as { session_id: string; application_id: string } | undefined;
  if (!row) throw new Error('Application session item was not found.');
  if (status === 'awaiting_approval') {
    const review = client.prepare('SELECT final_reviewed_at FROM applications WHERE id = ?')
      .get(row.application_id) as { final_reviewed_at: string | null } | undefined;
    if (!review?.final_reviewed_at) {
      throw new Error('Complete and confirm the final review before marking this application ready.');
    }
  }
  const changed = client.prepare("UPDATE application_session_items SET status = ?, last_error = ?, updated_at = ? WHERE id = ? AND status IN ('preparing','ready','awaiting_approval','queued','needs_user','paused')").run(status, message?.slice(0, 500) ?? null, now(), id).changes;
  if (!changed) throw new Error('This application queue item cannot be changed from its current state.');
  if (status === 'ready' || status === 'awaiting_approval') {
    client.prepare("UPDATE applications SET status = 'ready', updated_at = ? WHERE id = ? AND status IN ('saved','preparing')").run(now(), row.application_id);
  }
  if (status === 'needs_user') {
    client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = 'An application outcome needs manual verification', pause_reason_code = 'uncertain_submission', updated_at = ? WHERE id = ?").run(now(), row.session_id);
    client.prepare("UPDATE application_session_items SET status = 'paused', updated_at = ? WHERE session_id = ? AND status IN ('queued','preparing','ready','awaiting_approval')").run(now(), row.session_id);
  }
  if (status === 'awaiting_approval') {
    createUserNotification({
      kind: 'action_required',
      title: 'Application ready for your review',
      body: 'A prepared application is waiting for your final review and approval before submission.',
      href: '/application-sessions',
      dedupeKey: 'application-review:' + id
    });
  } else if (status === 'needs_user') {
    createUserNotification({
      kind: 'action_required',
      title: 'Application needs your attention',
      body: message?.trim() || 'A queued application has paused and needs you to review the employer page.',
      href: '/application-sessions',
      dedupeKey: 'application-action:' + id + ':' + now()
    });
  }
  audit('application_session_item_' + status, 'application_session_item', id);
}

export function getActiveApplicationSessionItemForApplication(applicationId: string): {
  sessionId: string;
  itemId: string;
  status: string;
  accountId: string | null;
  sessionStatus: string;
  lastError: string | null;
} | null {
  const row = getDatabase().sqlite.prepare(
    "SELECT i.session_id AS sessionId, i.id AS itemId, i.status, i.account_id AS accountId, s.status AS sessionStatus, i.last_error AS lastError FROM application_session_items i JOIN application_sessions s ON s.id = i.session_id WHERE i.application_id = ? AND i.status IN ('queued','preparing','ready','awaiting_approval','submitting','needs_user','paused') ORDER BY i.updated_at DESC LIMIT 1"
  ).get(applicationId) as {
    sessionId: string; itemId: string; status: string; accountId: string | null;
    sessionStatus: string; lastError: string | null;
  } | undefined;
  return row ?? null;
}

export function pauseApplicationSessionItemForInput(itemId: string, message: string): void {
  const client = getDatabase().sqlite;
  const row = client.prepare(
    'SELECT session_id AS sessionId, application_id AS applicationId FROM application_session_items WHERE id = ?'
  ).get(itemId) as { sessionId: string; applicationId: string } | undefined;
  if (!row) throw new Error('Application queue item was not found.');
  const reason = 'Auto Apply needs your input: ' + message.replace(/\s+/g, ' ').slice(0, 450);
  const timestamp = now();
  client.transaction(() => {
    const changed = client.prepare(
      "UPDATE application_session_items SET status = 'paused', last_error = ?, updated_at = ? WHERE id = ? AND status IN ('preparing','queued','paused')"
    ).run(reason, timestamp, itemId).changes;
    if (!changed) throw new Error('This application can no longer be paused for input.');
    client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = ?, pause_reason_code = 'user_input_required', updated_at = ? WHERE id = ?")
      .run(reason, timestamp, row.sessionId);
  }).immediate();
  createUserNotification({
    kind: 'action_required',
    title: 'Auto Apply is waiting for information',
    body: message.replace(/\s+/g, ' ').slice(0, 300),
    href: '/applications',
    dedupeKey: 'auto-apply-input:' + itemId + ':' + timestamp
  });
  audit('application_auto_apply_paused_for_input', 'application_session_item', itemId);
}

export function retryApplicationSessionItem(id: string): void {
  const client = getDatabase().sqlite;
  client.transaction(() => {
    const row = client.prepare('SELECT i.session_id AS sessionId, i.application_id AS applicationId, i.status, i.attempts, s.status AS sessionStatus, a.status AS applicationStatus FROM application_session_items i JOIN application_sessions s ON s.id = i.session_id JOIN applications a ON a.id = i.application_id WHERE i.id = ?').get(id) as { sessionId: string; applicationId: string; status: string; attempts: number; sessionStatus: string; applicationStatus: string } | undefined;
    if (!row || row.status !== 'failed') throw new Error('Only a known failed preparation can be retried.');
    if (row.attempts >= 10) throw new Error('The retry limit has been reached.');
    if (['applied','withdrawn','closed'].includes(row.applicationStatus)) throw new Error('This application is no longer eligible for retry.');
    const duplicate = client.prepare("SELECT 1 FROM application_session_items WHERE application_id = ? AND id <> ? AND status IN ('queued','preparing','ready','awaiting_approval','submitting','needs_user','paused') LIMIT 1").get(row.applicationId, id);
    if (duplicate) throw new Error('Another queue already contains this application.');
    if (row.sessionStatus === 'stopped') throw new Error('A stopped session cannot be retried. Create a new session instead.');
    client.prepare("UPDATE application_session_items SET status = 'queued', last_error = NULL, updated_at = ? WHERE id = ? AND status = 'failed'").run(now(), id);
    if (['completed','failed'].includes(row.sessionStatus)) client.prepare("UPDATE application_sessions SET status = 'queued', pause_reason = NULL, pause_reason_code = NULL, completed_at = NULL, updated_at = ? WHERE id = ?").run(now(), row.sessionId);
  }).immediate();
  audit('application_session_item_retried', 'application_session_item', id);
}

export function confirmApplicationSessionItemDuplicateOverride(id: string): void {
  const changed = getDatabase().sqlite.prepare(
    "UPDATE application_session_items SET duplicate_override_confirmed = 1, updated_at = ? WHERE id = ? AND status IN ('preparing','ready','awaiting_approval','needs_user','paused')"
  ).run(now(), id).changes;
  if (!changed) throw new Error('The application queue item cannot store a duplicate override in its current state.');
}

export function getApplicationSessionItem(id: string): {
  sessionId: string;
  applicationId: string;
  mode: ApplicationSessionMode;
  accountId: string | null;
  adapter: ApplicationAdapter | null;
  status: string;
  duplicateOverrideConfirmed: boolean;
} | null {
  const row = getDatabase().sqlite.prepare(
    'SELECT i.session_id AS sessionId, i.application_id AS applicationId, i.account_id AS accountId, i.status, i.duplicate_override_confirmed AS duplicateOverrideConfirmed, s.mode FROM application_session_items i JOIN application_sessions s ON s.id = i.session_id WHERE i.id = ?'
  ).get(id) as {
    sessionId: string;
    applicationId: string;
    accountId: string | null;
    status: string;
    duplicateOverrideConfirmed: number;
    mode: ApplicationSessionMode;
  } | undefined;
  if (!row) return null;
  return { ...row, duplicateOverrideConfirmed: row.duplicateOverrideConfirmed === 1, adapter: adapterForApplication(row.applicationId) };
}

export interface ApplicationCapabilityStatus {
  allowed: boolean;
  capability: ApplicationCapability;
  employerName: string;
  title: string;
  host: string | null;
  platformId: string | null;
  permissionStatus: ApplicationAdapter['permissionStatus'] | null;
  allowedCapabilities: ApplicationCapability[];
  reason: string | null;
}

function getApplicationCapabilityStatusAndAdapter(
  applicationId: string,
  capability: ApplicationCapability
): { status: ApplicationCapabilityStatus; adapter: ApplicationAdapter | null } {
  const target = resolveApplication(applicationId);
  const adapter = adapterForApplication(applicationId, target);
  const defaultCapabilities = getApplicationPermissionDefaults();
  const allowedCapabilities = adapter?.allowedCapabilities ?? defaultCapabilities;
  let reason: string | null = null;

  if (!target.host || !target.platformId) {
    reason = 'The saved URL is not a direct employer application page. Use an employer-hosted application URL; job-board listings are not automated.';
  } else if (!isApplicationAdapterCapabilitySupported(target.platformId as (typeof APPLICATION_ADAPTER_IDS)[number], capability)) {
    reason = 'This ATS is recognized, but this operation is not implemented and acceptance-tested for the adapter. Use the employer website manually.';
  } else if (adapter?.permissionStatus === 'blocked') {
    reason = 'Application automation is blocked for this employer record. Unblock it by editing the employer record before continuing.';
  } else if (!allowedCapabilities.includes(capability)) {
    reason = adapter && !adapter.inheritsPermissionDefaults
      ? 'The permissions override for this employer board does not include "' + capability + '". Edit this board under Application Sessions → Employer adapter permissions.'
      : 'The workspace Employer board permission defaults do not include "' + capability + '". Enable it under Settings → Preferences or override permissions for this board.';
  }

  return {
    status: {
      allowed: reason === null,
      capability,
      employerName: target.employerName,
      title: target.title,
      host: target.host,
      platformId: target.platformId,
      permissionStatus: adapter?.permissionStatus ?? 'declared',
      allowedCapabilities: [...allowedCapabilities],
      reason
    },
    adapter
  };
}

export function getApplicationAdapterMappingConfig(applicationId: string): ApplicationAdapterMappingConfig {
  const target = resolveApplication(applicationId);
  return adapterForApplication(applicationId, target)?.mappingConfig ?? DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG;
}

export function getApplicationCapabilityStatus(applicationId: string, capability: ApplicationCapability): ApplicationCapabilityStatus {
  return getApplicationCapabilityStatusAndAdapter(applicationId, capability).status;
}

export function requireApplicationCapability(applicationId: string, capability: ApplicationCapability): ApplicationAdapter {
  const { status, adapter } = getApplicationCapabilityStatusAndAdapter(applicationId, capability);
  if (!status.allowed) throw new Error(status.reason ?? 'The employer permission does not allow this application action.');
  if (adapter) return adapter;
  return ensureApplicationAdapter({
    host: status.host,
    platformId: status.platformId,
    employerName: status.employerName,
    title: status.title
  }) ?? (() => { throw new Error('The employer application destination could not be resolved.'); })();
}

export function recordManualApplicationSubmission(itemId: string, confirmed: boolean): void {
  if (confirmed !== true) throw new Error('Explicit confirmation of manual employer submission is required.');
  const client = getDatabase().sqlite;
  const row = client.prepare(
    "SELECT i.session_id AS sessionId, i.application_id AS applicationId, i.status AS itemStatus, i.adapter_id AS adapterId, a.status AS applicationStatus FROM application_session_items i JOIN application_sessions s ON s.id = i.session_id JOIN applications a ON a.id = i.application_id WHERE i.id = ? AND i.status IN ('awaiting_approval','needs_user') AND s.mode = 'prepare' AND a.final_reviewed_at IS NOT NULL"
  ).get(itemId) as { sessionId: string; applicationId: string; itemStatus: string; adapterId: string | null; applicationStatus: string } | undefined;
  if (!row) throw new Error('Complete the final review before recording a user-confirmed manual submission.');
  const timestamp = now();
  client.transaction(() => {
    const changed = client.prepare(
      "UPDATE application_session_items SET status = 'submitted', submission_result = ?, submitted_at = ?, last_error = NULL, updated_at = ? WHERE id = ? AND status IN ('awaiting_approval','needs_user')"
    ).run(row.itemStatus === 'needs_user' ? 'User verified the employer submission after an uncertain automated result.' : 'User confirmed manual submission on employer site.', timestamp, timestamp, itemId).changes;
    if (!changed) throw new Error('This application was already recorded or is no longer awaiting confirmation.');
    const prior = client.prepare('SELECT id, status, confirmation_snapshot_json AS confirmationSnapshotJson FROM application_submission_runs WHERE application_id = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(row.applicationId) as { id: string; status: string; confirmationSnapshotJson: string | null } | undefined;
    if (prior?.status === 'submitted') throw new Error('A submission is already recorded for this application.');
    if (prior?.status === 'uncertain') {
      client.prepare("UPDATE application_submission_runs SET status = 'submitted', error = NULL, result_json = ?, confirmation_snapshot_json = ?, completed_at = ?, updated_at = ? WHERE id = ?")
        .run(
          JSON.stringify({ method: 'manual_verification', result: 'User verified the employer submission.' }),
          createResolvedApplicationSubmissionConfirmationSnapshot({
            state: 'manual_submission_verified',
            result: 'User verified the employer submission in the employer account.',
            previousSnapshotJson: prior.confirmationSnapshotJson,
            recordedAt: timestamp
          }),
          timestamp,
          timestamp,
          prior.id
        );
    } else {
      client.prepare('INSERT INTO application_submission_runs (id, application_id, session_id, session_item_id, adapter_id, approval_hash, status, manual_review_confirmed_at, approved_at, completed_at, result_json, confirmation_snapshot_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          randomUUID(), row.applicationId, row.sessionId, itemId, row.adapterId,
          createHash('sha256').update('manual:' + itemId + ':' + timestamp).digest('hex'),
          'submitted', timestamp, timestamp, timestamp,
          JSON.stringify({ method: 'manual', result: 'User confirmed submission on employer site.' }),
          createApplicationSubmissionConfirmationSnapshot({
            state: 'manual_submission_verified',
            result: 'User confirmed the employer submission on the employer site.',
            recordedAt: timestamp
          }),
          timestamp,
          timestamp
        );
    }
    captureAppliedResumeVariant(row.applicationId);
    client.prepare("UPDATE applications SET status = 'applied', applied_at = COALESCE(applied_at, ?), follow_up_at = COALESCE(follow_up_at, ?), updated_at = ? WHERE id = ?")
      .run(timestamp, getDefaultApplicationFollowUpAt(new Date(timestamp)), timestamp, row.applicationId);
    if (row.applicationStatus !== 'applied') client.prepare(
      "INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at, note) VALUES (?, ?, ?, 'applied', ?, 'User confirmed submission on employer site')"
    ).run(randomUUID(), row.applicationId, row.applicationStatus, timestamp);
    client.prepare(
      "UPDATE application_sessions SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM application_session_items WHERE session_id = ? AND status NOT IN ('submitted','blocked','failed'))"
    ).run(timestamp, timestamp, row.sessionId, row.sessionId);
  }).immediate();
  audit('application_manual_submission_confirmed', 'application_session_item', itemId);
}

export function recordManualNonSubmission(itemId: string, confirmed: boolean): void {
  if (confirmed !== true) throw new Error('Explicit confirmation that the employer did not receive the application is required.');
  const client = getDatabase().sqlite;
  const row = client.prepare(
    "SELECT i.session_id AS sessionId, i.application_id AS applicationId, i.status AS itemStatus FROM application_session_items i JOIN applications a ON a.id = i.application_id WHERE i.id = ? AND i.status = 'needs_user' AND a.final_reviewed_at IS NOT NULL"
  ).get(itemId) as { sessionId: string; applicationId: string; itemStatus: string } | undefined;
  if (!row) throw new Error('Only an uncertain application with a completed final review can be resolved this way.');
  const timestamp = now();
  client.transaction(() => {
    const prior = client.prepare("SELECT id, status, confirmation_snapshot_json AS confirmationSnapshotJson FROM application_submission_runs WHERE application_id = ? ORDER BY created_at DESC, id DESC LIMIT 1")
      .get(row.applicationId) as { id: string; status: string; confirmationSnapshotJson: string | null } | undefined;
    if (!prior || prior.status !== 'uncertain') throw new Error('There is no uncertain submission to resolve.');
    const changed = client.prepare("UPDATE application_submission_runs SET status = 'failed', error = 'User verified that the employer did not receive this application.', confirmation_snapshot_json = ?, completed_at = ?, updated_at = ? WHERE id = ? AND status = 'uncertain'")
      .run(
        createResolvedApplicationSubmissionConfirmationSnapshot({
          state: 'manual_not_submitted_verified',
          result: 'User verified that the employer did not receive the application.',
          previousSnapshotJson: prior.confirmationSnapshotJson,
          recordedAt: timestamp
        }),
        timestamp,
        timestamp,
        prior.id
      ).changes;
    if (!changed) throw new Error('The submission outcome was already resolved.');
    client.prepare("UPDATE application_session_items SET status = 'failed', submission_result = 'User verified not submitted; retry requires a new review and approval.', last_error = 'User verified the previous attempt was not submitted.', updated_at = ? WHERE id = ? AND status = 'needs_user'")
      .run(timestamp, itemId);
    client.prepare("UPDATE applications SET final_reviewed_at = NULL, status = CASE WHEN status = 'ready' THEN 'preparing' ELSE status END, updated_at = ? WHERE id = ?")
      .run(timestamp, row.applicationId);
    client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = 'Previous submission verified not sent; review before retrying', pause_reason_code = 'manual_review_required', updated_at = ? WHERE id = ?")
      .run(timestamp, row.sessionId);
  }).immediate();
  audit('application_submission_verified_not_sent', 'application_session_item', itemId);
}

export function stableApplicationAnswerQuestionKey(questionKey: string): string {
  const normalized = questionKey.trim();
  const match = /^(question-[a-f0-9]{20})(?:-\d{1,3})?$/.exec(normalized);
  return match?.[1] ?? normalized;
}

export function saveApplicationAnswerDraft(
  applicationId: string,
  questionKey: string,
  answer: string,
  reviewed: boolean,
  reuseGlobally = true,
  reusableQuestionKey?: string
): void {
  if (!isVaultUnlocked()) throw new Error('Unlock the credential vault before saving screening-answer drafts.');
  const normalized = questionKey.trim();
  const reusableKey = reusableQuestionKey ?? stableApplicationAnswerQuestionKey(normalized);
  if (!/^question-[a-f0-9]{20}$/.test(reusableKey) || normalized.length > 160 || answer.length > 10000) {
    throw new Error('The answer draft is too large or its question key is invalid.');
  }
  const id = randomUUID();
  const plaintext = Buffer.from(answer, 'utf8');
  let ciphertext: string;
  const questionDigest = createHash('sha256').update(normalized).digest('hex');
  try { ciphertext = encryptVaultArtifact('application-answer-v1:' + applicationId + ':' + questionDigest, plaintext); }
  finally { plaintext.fill(0); }
  const timestamp = now();
  const client = getDatabase().sqlite;
  client.transaction(() => {
    client.prepare(
      'INSERT INTO application_answer_drafts (id, application_id, question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(application_id, question_key) DO UPDATE SET ciphertext = excluded.ciphertext, reviewed_at = excluded.reviewed_at, updated_at = excluded.updated_at'
    ).run(id, applicationId, normalized, ciphertext, reviewed ? timestamp : null, timestamp, timestamp);
    if (reviewed && reuseGlobally) {
      const reusablePlaintext = Buffer.from(answer, 'utf8');
      let reusableCiphertext: string;
      try { reusableCiphertext = encryptVaultArtifact('reusable-application-answer-v1:' + reusableKey, reusablePlaintext); }
      finally { reusablePlaintext.fill(0); }
      client.prepare(
        'INSERT INTO application_answer_library (question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(question_key) DO UPDATE SET ciphertext = excluded.ciphertext, reviewed_at = excluded.reviewed_at, updated_at = excluded.updated_at'
      ).run(reusableKey, reusableCiphertext, timestamp, timestamp, timestamp);
    }
  })();
  audit(reviewed ? 'application_answer_reviewed' : 'application_answer_saved', 'application', applicationId);
}

export function listApplicationAnswerDrafts(applicationId: string): Array<{
  questionKey: string;
  answer: string;
  reviewedAt: string | null;
  reusable: boolean;
  scope: 'shared' | 'application';
}> {
  if (!isVaultUnlocked()) throw new Error('Unlock the credential vault before viewing screening-answer drafts.');
  const client = getDatabase().sqlite;
  const answers = new Map<string, {
    questionKey: string;
    ciphertext: string;
    reviewedAt: string | null;
    reusable: boolean;
    scope: 'shared' | 'application';
    purpose: string;
  }>();
  const reusableRows = client.prepare(
    'SELECT question_key AS questionKey, ciphertext, reviewed_at AS reviewedAt FROM application_answer_library ORDER BY question_key'
  ).all() as Array<{ questionKey: string; ciphertext: string; reviewedAt: string | null }>;
  for (const row of reusableRows) {
    answers.set(row.questionKey, {
      ...row,
      reusable: true,
      scope: 'shared',
      purpose: 'reusable-application-answer-v1:' + row.questionKey
    });
  }
  const applicationRows = client.prepare(
    'SELECT question_key AS questionKey, ciphertext, reviewed_at AS reviewedAt FROM application_answer_drafts WHERE application_id = ? ORDER BY question_key'
  ).all(applicationId) as Array<{ questionKey: string; ciphertext: string; reviewedAt: string | null }>;
  for (const row of applicationRows) {
    const reusableKey = stableApplicationAnswerQuestionKey(row.questionKey);
    const shared = answers.get(reusableKey);
    const questionDigest = createHash('sha256').update(row.questionKey).digest('hex');
    const applicationPurpose = 'application-answer-v1:' + applicationId + ':' + questionDigest;
    if (shared) {
      const sharedBytes = decryptVaultArtifact(shared.purpose, shared.ciphertext);
      const applicationBytes = decryptVaultArtifact(applicationPurpose, row.ciphertext);
      let identical = false;
      try { identical = sharedBytes.equals(applicationBytes); }
      finally {
        sharedBytes.fill(0);
        applicationBytes.fill(0);
      }
      if (identical) {
        answers.set(reusableKey, { ...shared, questionKey: row.questionKey });
        continue;
      }
      if (!row.reviewedAt) continue;
    }
    answers.set(reusableKey, {
      ...row,
      reusable: false,
      scope: 'application',
      purpose: applicationPurpose
    });
  }
  return [...answers.values()].map((row) => {
    const bytes = decryptVaultArtifact(row.purpose, row.ciphertext);
    try {
      return {
        questionKey: row.questionKey,
        answer: bytes.toString('utf8'),
        reviewedAt: row.reviewedAt,
        reusable: row.reusable,
        scope: row.scope
      };
    } finally {
      bytes.fill(0);
    }
  });
}
