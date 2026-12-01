import { json } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/db/index.js';
import { readBoundedRequestText } from '#lib/server/external-import-auth.js';
import { employerDiscoveryImportSchema, resolveEmployerDiscovery } from '#lib/server/employer-discovery.js';
import type { RequestHandler } from './$types.js';

const schema = employerDiscoveryImportSchema;

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(await readBoundedRequestText(request, 2 * 1024 * 1024)); } catch (error) { return json({ error: error instanceof Error ? error.message : 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'WDC discovery payload is invalid.' }, { status: 400 });
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  const insert = client.prepare(`
    INSERT INTO employer_board_discoveries (
      domain, sample_url, job_posting_records, samples_json, files_json, source_release, first_seen_at, last_seen_at, resolved_kind, resolved_identifier, resolution_status, last_resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(domain) DO UPDATE SET
      sample_url = CASE WHEN excluded.source_release <> employer_board_discoveries.source_release OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records THEN excluded.sample_url ELSE employer_board_discoveries.sample_url END,
      job_posting_records = CASE WHEN excluded.source_release <> employer_board_discoveries.source_release THEN excluded.job_posting_records ELSE MAX(employer_board_discoveries.job_posting_records, excluded.job_posting_records) END,
      samples_json = CASE WHEN excluded.source_release <> employer_board_discoveries.source_release OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records THEN excluded.samples_json ELSE employer_board_discoveries.samples_json END,
      files_json = CASE WHEN excluded.source_release <> employer_board_discoveries.source_release OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records THEN excluded.files_json ELSE employer_board_discoveries.files_json END,
      source_release = excluded.source_release, last_seen_at = excluded.last_seen_at,
      resolved_kind = CASE WHEN excluded.source_release <> employer_board_discoveries.source_release OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records THEN excluded.resolved_kind ELSE employer_board_discoveries.resolved_kind END,
      resolved_identifier = CASE WHEN excluded.source_release <> employer_board_discoveries.source_release OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records THEN excluded.resolved_identifier ELSE employer_board_discoveries.resolved_identifier END,
      resolution_status = excluded.resolution_status, last_resolved_at = excluded.last_resolved_at
  `);
  const imported = client.transaction(() => {
    for (const candidate of parsed.data.candidates) {
      const sampleUrl = candidate.samples[0] ?? 'https://' + candidate.domain + '/';
      const resolved = resolveEmployerDiscovery(sampleUrl, candidate.domain);
      if (!resolved) throw new Error('WDC sample URL could not be resolved safely.');
      insert.run(candidate.domain, sampleUrl, candidate.jobPostingRecords, JSON.stringify(candidate.samples), JSON.stringify(candidate.files), parsed.data.sourceRelease, now, now,
        resolved.providerDetected ? resolved.kind : null, resolved.identifier,
        resolved.providerDetected ? 'provider_detected' : 'career_page_candidate', now);
    }
    return parsed.data.candidates.length;
  })();
  return json({ ok: true, imported });
};
