import { json } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/db/index.js';
import { pruneSourceHealthEvents } from '#lib/server/jobs.js';
import { collectPublicPageJobs } from '#lib/server/public-pages.js';
import { SourcePermissionError, assertSourceCapabilities } from '#lib/server/source-access.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const client = getDatabase().sqlite;
  const source = client.prepare('SELECT id, kind, display_name AS displayName, identifier FROM source_configurations WHERE id = ?')
    .get(params.id) as { id: string; kind: string; displayName: string; identifier: string } | undefined;
  if (!source) return json({ error: 'Source was not found.' }, { status: 404 });
  if (source.kind !== 'public_page') return json({ error: 'Only public career-page sources can be previewed here.' }, { status: 400 });

  const started = Date.now();
  const checkedAt = new Date(started).toISOString();
  try {
    assertSourceCapabilities(source.id, ['jobs.discover', 'jobs.fetch_details']);
    const result = await collectPublicPageJobs({
      id: source.id,
      kind: 'public_page',
      displayName: source.displayName,
      identifier: source.identifier,
      enabled: false
    }, { searchQuery: '', targetTitles: [], locationLabel: '' });
    if (result.requestLimitReached && result.pagesFetched === 0) {
      throw new Error('This source has reached its approved request budget. Wait at least one minute before testing again.');
    }
    client.prepare('UPDATE source_configurations SET last_tested_at = ?, last_test_error = NULL WHERE id = ?')
      .run(checkedAt, source.id);
    client.prepare(`INSERT INTO source_health_events
      (source_configuration_id, search_run_id, status, started_at, completed_at, duration_ms, jobs_returned)
      VALUES (?, NULL, 'success', ?, ?, ?, ?)`)
      .run(source.id, checkedAt, new Date().toISOString(), Math.max(0, Date.now() - started), result.jobs.length);
    pruneSourceHealthEvents();
    return json({
      ok: true,
      count: result.jobs.length,
      discoveredBoards: result.discoveredBoards,
      pagesFetched: result.pagesFetched,
      requestLimitReached: result.requestLimitReached,
      pageLimitReached: result.pageLimitReached,
      timeLimitReached: result.timeLimitReached,
      preview: result.jobs.slice(0, 10).map((job) => ({
        title: job.title,
        employerName: job.employerName,
        locationText: job.locationText,
        employmentType: job.employmentType,
        workArrangement: job.workArrangement,
        postedAt: job.postedAt,
        sourceUrl: job.sourceUrl
      }))
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 250) : 'Public career page test failed.';
    client.prepare('UPDATE source_configurations SET last_tested_at = ?, last_test_error = ? WHERE id = ?')
      .run(checkedAt, message, source.id);
    client.prepare(`INSERT INTO source_health_events
      (source_configuration_id, search_run_id, status, started_at, completed_at, duration_ms, jobs_returned, error_code, error_message)
      VALUES (?, NULL, 'failure', ?, ?, ?, 0, ?, ?)`)
      .run(source.id, checkedAt, new Date().toISOString(), Math.max(0, Date.now() - started),
        error instanceof SourcePermissionError ? error.code : 'PUBLIC_PAGE_TEST_FAILED', message);
    pruneSourceHealthEvents();
    return json({ error: message }, { status: error instanceof SourcePermissionError ? 403 : 422 });
  }
};
