import { SOURCE_ADAPTERS } from '../src/lib/server/source-adapters.js';
import { addSource } from '../src/lib/server/jobs.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import { assertSourceCapabilities, getSourceAccessPolicy, requiresSourceAccessPolicy, saveSourceAccessPolicy } from '../src/lib/server/source-access.js';
import type { SourceConfig, SourceKind, SourceFetchDiagnostics } from '../src/lib/server/sources.js';

const allowedKinds = new Set(Object.keys(SOURCE_ADAPTERS));
const specification = process.env.MAXER_LIVE_SOURCE_BOARDS?.trim();
const authorized = process.env.MAXER_LIVE_SOURCE_AUTHORIZED === 'true';
const evidenceUrl = process.env.MAXER_LIVE_SOURCE_POLICY_EVIDENCE_URL?.trim() ?? '';
const permissionBasis = process.env.MAXER_LIVE_SOURCE_PERMISSION_BASIS?.trim() ?? 'written_authorization';

if (process.env.MAXER_LIVE_SOURCE_TESTS !== '1' || !specification) {
  process.stderr.write('Set MAXER_LIVE_SOURCE_TESTS=1 and MAXER_LIVE_SOURCE_BOARDS before running this opt-in network test.\n');
  process.exitCode = 2;
} else {
  const boards = specification.split(';').map((part) => part.trim()).filter(Boolean);
  if (boards.length === 0 || boards.length > 20) {
    process.stderr.write('Provide between 1 and 20 source boards.\n');
    process.exitCode = 2;
  } else {
    const query = (process.env.MAXER_LIVE_SOURCE_QUERY ?? 'customer service').trim().slice(0, 100);
    const location = (process.env.MAXER_LIVE_SOURCE_LOCATION ?? 'United States').trim().slice(0, 100);
    const options = {
      searchQuery: query,
      targetTitles: query ? [query] : [],
      locationLabel: location,
      nearbyPostalCodes: [],
      radiusMiles: 25
    };
    const summary: Array<Record<string, string | number | boolean>> = [];
    let failed = 0;
    const client = getDatabase().sqlite;
    for (const [index, entry] of boards.entries()) {
      const separator = entry.indexOf('=');
      if (separator < 1) {
        summary.push({ source: entry.slice(0, 80), status: 'invalid', error: 'Expected kind=identifier.' });
        failed++;
        continue;
      }
      const kind = entry.slice(0, separator).trim() as SourceKind;
      const identifier = entry.slice(separator + 1).trim();
      if (!allowedKinds.has(kind) || !identifier || identifier.length > 2048 || kind === 'public_page') {
        summary.push({ source: entry.slice(0, 80), status: 'invalid', error: 'Unsupported source kind or identifier.' });
        failed++;
        continue;
      }
      const adapter = SOURCE_ADAPTERS[kind];
      const displayName = 'Live smoke ' + kind + ' ' + index;
      const existing = client.prepare('SELECT id FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)')
        .get(kind, identifier) as { id: string } | undefined;
      let sourceId: string;
      try {
        sourceId = existing?.id ?? addSource({ kind, displayName, identifier, enabled: false }).id;
      } catch (error) {
        failed++;
        summary.push({
          source: kind + ':' + identifier.slice(0, 100),
          status: 'invalid',
          error: error instanceof Error ? error.message.slice(0, 180) : 'Source configuration failed.'
        });
        continue;
      }

      const policyRequired = requiresSourceAccessPolicy(kind);
      if (policyRequired) {
        const policy = getSourceAccessPolicy(sourceId);
        const approved = policy?.status === 'approved'
          && policy.capabilities.filter((item) => ['jobs.discover','jobs.fetch_details','jobs.store','jobs.display'].includes(item.capability))
            .every((item) => item.allowed && item.permissionBasis && (item.evidenceUrl || policy.evidenceUrl || policy.termsUrl));
        if (!approved) {
          if (!authorized || !evidenceUrl || !/^https:\/\//i.test(evidenceUrl)
            || !['api_documentation','terms_of_service','partner_agreement','written_authorization'].includes(permissionBasis)) {
            failed++;
            summary.push({
              source: kind + ':' + identifier.slice(0, 100),
              status: 'policy-required',
              error: 'Set the authorized-to-test confirmation, an HTTPS permission evidence URL, and a permission basis before testing this tenant-specific source.'
            });
            continue;
          }
          const capabilities = adapter.capabilities.map((capability) => ({
            capability,
            allowed: true,
            permissionBasis: permissionBasis as 'api_documentation' | 'terms_of_service' | 'partner_agreement' | 'written_authorization',
            evidenceUrl
          }));
          saveSourceAccessPolicy(sourceId, {
            status: 'approved',
            evidenceUrl,
            termsUrl: evidenceUrl,
            attributionText: null,
            retentionDays: null,
            requestsPerMinute: adapter.defaultRequestsPerMinute,
            maxPages: adapter.maxPages,
            reviewNotes: 'Explicitly authorized one-off live adapter smoke test.',
            approvalExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            capabilities
          });
        }
      }
      try {
        assertSourceCapabilities(sourceId, ['jobs.discover','jobs.fetch_details','jobs.store','jobs.display']);
      } catch (error) {
        failed++;
        summary.push({
          source: kind + ':' + identifier.slice(0, 100),
          status: 'policy-required',
          error: error instanceof Error ? error.message.slice(0, 180) : 'Source access is not approved.'
        });
        continue;
      }

      const config: SourceConfig = {
        id: sourceId,
        kind,
        displayName,
        identifier,
        enabled: false
      };
      const diagnostics: SourceFetchDiagnostics = {
        recordsSeen: 0,
        recordsRejected: 0,
        recordsDeduplicated: 0
      };
      try {
        const jobs = await adapter.fetch(config, options, diagnostics);
        const status = diagnostics.recordsSeen > 0 && jobs.length === 0 ? 'parse-warning' : jobs.length > 0 ? 'ok' : 'empty';
        if (status === 'parse-warning' || status === 'empty') failed++;
        summary.push({
          source: kind + ':' + identifier.slice(0, 100),
          status,
          recordsSeen: diagnostics.recordsSeen,
          normalized: jobs.length,
          rejected: diagnostics.recordsRejected,
          deduplicated: diagnostics.recordsDeduplicated
        });
      } catch (error) {
        failed++;
        summary.push({
          source: kind + ':' + identifier.slice(0, 100),
          status: 'failed',
          recordsSeen: diagnostics.recordsSeen,
          rejected: diagnostics.recordsRejected,
          error: error instanceof Error ? error.message.slice(0, 180) : 'Provider request failed.'
        });
      }
    }
    process.stdout.write(JSON.stringify({
      query,
      location,
      checked: summary.length,
      failed,
      results: summary
    }, null, 2) + '\n');
    if (failed > 0) process.exitCode = 1;
  }
}
