import { SOURCE_ADAPTERS } from '../src/lib/server/source-adapters.js';
import type { SourceConfig, SourceKind, SourceFetchDiagnostics } from '../src/lib/server/sources.js';

const allowedKinds = new Set(Object.keys(SOURCE_ADAPTERS));
const specification = process.env.MAXER_LIVE_SOURCE_BOARDS?.trim();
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
      const config: SourceConfig = {
        id: 'live-smoke-' + index,
        kind,
        displayName: 'Live smoke ' + kind,
        identifier,
        enabled: true
      };
      const diagnostics: SourceFetchDiagnostics = {
        recordsSeen: 0,
        recordsRejected: 0,
        recordsDeduplicated: 0
      };
      try {
        const jobs = await adapter.fetch(config, options, diagnostics);
        const status = diagnostics.recordsSeen > 0 && jobs.length === 0 ? 'parse-warning' : jobs.length > 0 ? 'ok' : 'empty';
        if (status === 'parse-warning') failed++;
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
