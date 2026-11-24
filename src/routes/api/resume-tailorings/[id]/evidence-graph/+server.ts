import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { getResumeTailoring, ResumeTailoringError } from '#lib/server/resume-tailorings.js';
import { buildEvidenceGraph, evidenceGraphCsv } from '#lib/server/resume-preparation.js';

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const tailoring = getResumeTailoring(params.id);
    const rows = buildEvidenceGraph(tailoring);
    if (url.searchParams.get('format') === 'csv') {
      const filename = (tailoring.content.targetTitle || tailoring.jobTitle).toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'resume';
      return new Response(evidenceGraphCsv(rows), {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="' + filename + '-evidence-traceability.csv"',
          'cache-control': 'no-store'
        }
      });
    }
    return json({ rows, count: rows.length }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    const status = cause instanceof ResumeTailoringError ? cause.status : 500;
    return json({ error: cause instanceof Error ? cause.message : 'Evidence graph could not be generated.' }, { status, headers: { 'cache-control': 'private, no-store' } });
  }
};
