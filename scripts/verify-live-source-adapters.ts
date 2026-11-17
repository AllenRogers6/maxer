import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { SOURCE_ADAPTERS } from '../src/lib/server/source-adapters.js';
import { addSource } from '../src/lib/server/jobs.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import { assertSourceCapabilities, getSourceAccessPolicy, requiresSourceAccessPolicy, saveSourceAccessPolicy } from '../src/lib/server/source-access.js';
import type { SourceConfig, SourceKind, SourceFetchDiagnostics } from '../src/lib/server/sources.js';

const kinds = Object.keys(SOURCE_ADAPTERS).filter((kind) => kind !== 'public_page') as SourceKind[];
const credentials: Partial<Record<SourceKind, string[]>> = {
  adzuna: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'],
  usajobs: ['USAJOBS_API_KEY', 'USAJOBS_USER_AGENT_EMAIL'],
  careeronestop: ['CAREERONESTOP_API_TOKEN', 'CAREERONESTOP_USER_ID'],
  jooble: ['JOOBLE_API_KEY']
};
const capabilities = ['jobs.discover', 'jobs.fetch_details', 'jobs.store', 'jobs.display'] as const;
type Status = 'ok' | 'empty' | 'parse-warning' | 'failed' | 'invalid' | 'policy-required' | 'credentials-required' | 'duplicate';

function safeIdentifier(value: string): string {
  try {
    const url = new URL(value);
    url.username = '';
    url.password = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/token|key|secret|password|auth|credential/i.test(key)) url.searchParams.set(key, '[redacted]');
    }
    return url.toString().slice(0, 180);
  } catch {
    return value.replace(/(token|key|secret|password|auth|credential)=([^&\s]+)/gi, '$1=[redacted]').slice(0, 180);
  }
}

function safeError(error: unknown): string {
  let message = error instanceof Error ? error.message : 'Provider request failed.';
  for (const [name, value] of Object.entries(process.env)) {
    if (value && value.length >= 4 && /key|token|password|secret|credential/i.test(name)) message = message.split(value).join('[redacted]');
  }
  return message.replace(/([?&](?:app_key|api_key|token|key|password|secret|authorization)=)[^&\s]+/gi, '$1[redacted]').slice(0, 200);
}

function writeReport(path: string, report: unknown): void {
  const target = resolve(path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  chmodSync(target, 0o600);
}

if (process.argv.includes('--list') || process.env.MAXER_LIVE_SOURCE_LIST === '1') {
  process.stdout.write(JSON.stringify({
    providers: kinds.map((kind) => ({
      kind,
      ...SOURCE_ADAPTERS[kind],
      permissionReviewRequired: requiresSourceAccessPolicy(kind),
      requiredEnvironment: credentials[kind] ?? []
    }))
  }, null, 2) + '\n');
} else {
  const specification = process.env.MAXER_LIVE_SOURCE_BOARDS?.trim() ?? '';
  if (process.env.MAXER_LIVE_SOURCE_TESTS !== '1' || !specification) {
    process.stderr.write('Set MAXER_LIVE_SOURCE_TESTS=1 and MAXER_LIVE_SOURCE_BOARDS. Use --list to inspect supported providers.\n');
    process.exitCode = 2;
  } else {
    const boards = specification.split(';').map((item) => item.trim()).filter(Boolean);
    if (!boards.length || boards.length > 50) {
      process.stderr.write('Provide between 1 and 50 explicitly configured boards.\n');
      process.exitCode = 2;
    } else {
      const query = (process.env.MAXER_LIVE_SOURCE_QUERY ?? 'customer service').trim().slice(0, 100);
      const location = (process.env.MAXER_LIVE_SOURCE_LOCATION ?? 'United States').trim().slice(0, 100);
      const options = { searchQuery: query, targetTitles: query ? [query] : [], locationLabel: location, nearbyPostalCodes: [], radiusMiles: 25 };
      const authorized = process.env.MAXER_LIVE_SOURCE_AUTHORIZED === 'true';
      const evidenceUrl = process.env.MAXER_LIVE_SOURCE_POLICY_EVIDENCE_URL?.trim() ?? '';
      const basis = process.env.MAXER_LIVE_SOURCE_PERMISSION_BASIS?.trim() ?? 'written_authorization';
      const requireResults = process.env.MAXER_LIVE_SOURCE_REQUIRE_RESULTS === '1';
      const client = getDatabase().sqlite;
      const results: Array<Record<string, string | number>> = [];
      const seen = new Set<string>();
      let failed = 0;

      for (const [index, entry] of boards.entries()) {
        const separator = entry.indexOf('=');
        const kindText = separator > 0 ? entry.slice(0, separator).trim() : '';
        const identifier = separator > 0 ? entry.slice(separator + 1).trim() : '';
        if (!kinds.includes(kindText as SourceKind) || !identifier || identifier.length > 2048) {
          results.push({ kind: kindText || 'unknown', source: safeIdentifier(identifier || entry), status: 'invalid', error: 'Expected a supported kind=identifier pair.' });
          failed++;
          continue;
        }

        const kind = kindText as SourceKind;
        const source = kind + ':' + safeIdentifier(identifier);
        const key = kind + ':' + identifier.toLowerCase();
        if (seen.has(key)) {
          results.push({ kind, source, status: 'duplicate', error: 'Board was listed more than once.' });
          failed++;
          continue;
        }
        seen.add(key);

        const missing = (credentials[kind] ?? []).filter((name) => !process.env[name]?.trim());
        if (missing.length) {
          results.push({ kind, source, status: 'credentials-required', error: 'Missing environment variables: ' + missing.join(', ') });
          failed++;
          continue;
        }

        const existing = client.prepare(
          'SELECT id, enabled, display_name AS displayName FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)'
        ).get(kind, identifier) as { id: string; enabled: number; displayName: string } | undefined;
        let sourceId: string;
        try {
          sourceId = existing?.id ?? addSource({ kind, displayName: 'Live verification ' + kind + ' ' + index, identifier, enabled: false }).id;
        } catch (error) {
          results.push({ kind, source, status: 'invalid', error: safeError(error) });
          failed++;
          continue;
        }

        if (requiresSourceAccessPolicy(kind)) {
          const policy = getSourceAccessPolicy(sourceId);
          const approved = policy?.status === 'approved' && capabilities.every((capability) => {
            const item = policy.capabilities.find((candidate) => candidate.capability === capability);
            return Boolean(item?.allowed && item.permissionBasis && (item.evidenceUrl || policy.evidenceUrl || policy.termsUrl));
          });
          if (!approved) {
            const validEvidence = /^https:\/\//i.test(evidenceUrl)
              && ['api_documentation', 'terms_of_service', 'partner_agreement', 'written_authorization'].includes(basis);
            if (existing?.enabled || !authorized || !validEvidence) {
              results.push({
                kind, source, status: 'policy-required',
                error: existing?.enabled
                  ? 'An enabled source without an approved policy is not temporarily approved. Disable it or approve its policy first.'
                  : 'Require explicit authorization, an HTTPS permission evidence URL, and a valid permission basis.'
              });
              failed++;
              continue;
            }
            try {
              saveSourceAccessPolicy(sourceId, {
                status: 'approved', evidenceUrl, termsUrl: evidenceUrl,
                attributionText: null, retentionDays: null,
                requestsPerMinute: SOURCE_ADAPTERS[kind].defaultRequestsPerMinute,
                maxPages: SOURCE_ADAPTERS[kind].maxPages,
                reviewNotes: 'Temporary, explicitly authorized live adapter verification.',
                approvalExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
                capabilities: SOURCE_ADAPTERS[kind].capabilities.map((capability) => ({
                  capability, allowed: true,
                  permissionBasis: basis as 'api_documentation' | 'terms_of_service' | 'partner_agreement' | 'written_authorization',
                  evidenceUrl
                }))
              });
            } catch (error) {
              results.push({ kind, source, status: 'policy-required', error: safeError(error) });
              failed++;
              continue;
            }
          }
        }

        try {
          assertSourceCapabilities(sourceId, capabilities);
        } catch (error) {
          results.push({ kind, source, status: 'policy-required', error: safeError(error) });
          failed++;
          continue;
        }

        const config: SourceConfig = {
          id: sourceId, kind, identifier, enabled: false,
          displayName: existing?.displayName ?? 'Live verification ' + kind
        };
        const diagnostics: SourceFetchDiagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
        const startedAt = Date.now();
        try {
          const jobs = await SOURCE_ADAPTERS[kind].fetch(config, options, diagnostics);
          const durationMs = Date.now() - startedAt;
          const status: Status = diagnostics.recordsSeen > 0 && jobs.length === 0
            ? 'parse-warning' : jobs.length > 0 ? 'ok' : 'empty';
          if (status === 'parse-warning' || status === 'empty' && requireResults) failed++;
          results.push({
            kind, source, status, recordsSeen: diagnostics.recordsSeen,
            normalized: jobs.length, rejected: diagnostics.recordsRejected,
            deduplicated: diagnostics.recordsDeduplicated, durationMs,
            ...(status === 'parse-warning' ? { error: 'Provider returned records but no job records were normalized.' } : {})
          });
        } catch (error) {
          failed++;
          results.push({
            kind, source, status: 'failed', recordsSeen: diagnostics.recordsSeen,
            normalized: 0, rejected: diagnostics.recordsRejected,
            deduplicated: diagnostics.recordsDeduplicated,
            durationMs: Date.now() - startedAt, error: safeError(error)
          });
        }
      }

      const providers = kinds.map((kind) => {
        const adapter = SOURCE_ADAPTERS[kind];
        const attempts = results.filter((result) => result.kind === kind);
        const verified = attempts.filter((result) => result.status === 'ok').length;
        return {
          kind, label: adapter.label, accessType: adapter.accessType,
          endpointHost: adapter.endpointHost,
          permissionReviewRequired: requiresSourceAccessPolicy(kind),
          configuredBoards: attempts.length, verifiedBoards: verified,
          status: verified ? 'verified' : attempts.length ? 'attempted-unverified' : 'not-tested',
          documentationUrl: adapter.documentationUrl
        };
      });
      const report = {
        generatedAt: new Date().toISOString(), query, location,
        checkedBoards: results.length,
        verifiedBoards: results.filter((result) => result.status === 'ok').length,
        emptyBoards: results.filter((result) => result.status === 'empty').length,
        failed, providers, results
      };
      process.stdout.write(JSON.stringify(report, null, 2) + '\n');
      const reportPath = process.env.MAXER_LIVE_SOURCE_REPORT_PATH?.trim();
      if (reportPath) writeReport(reportPath, report);
      if (failed) process.exitCode = 1;
    }
  }
}
