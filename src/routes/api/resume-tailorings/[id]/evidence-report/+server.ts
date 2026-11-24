import type { RequestHandler } from './$types.js';
import { getResumeTailoring, ResumeTailoringError } from '#lib/server/resume-tailorings.js';

function csv(value: string): string {
  const flattened = value.replace(/[\r\n]+/g, ' ');
  const safe = /^[\t ]*[=+\-@]/.test(flattened) ? "'" + flattened : flattened;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const tailoring = getResumeTailoring(params.id);
    const graph = tailoring.analysis.evidenceGraph ?? [];
    const rows = [['job_id','job_title','requirement','status','evidence_id','section','evidence_bullet','source_sha256']];
    for (const item of graph) {
      if (!item.evidence.length) rows.push([tailoring.jobId, tailoring.jobTitle, item.requirement, item.status, '', '', '', '']);
      for (const evidence of item.evidence) rows.push([
        tailoring.jobId, tailoring.jobTitle, item.requirement, item.status,
        evidence.evidenceId, evidence.section, evidence.bullet, evidence.sourceHash
      ]);
    }
    if (url.searchParams.get('format') === 'json') {
      return Response.json({ jobId: tailoring.jobId, jobTitle: tailoring.jobTitle, evidenceGraph: graph }, {
        headers: { 'cache-control': 'private, no-store' }
      });
    }
    const body = rows.map((row) => row.map(csv).join(',')).join('\r\n') + '\r\n';
    return new Response(body, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="maxer-evidence-traceability.csv"',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  } catch (error) {
    const status = error instanceof ResumeTailoringError ? error.status : 500;
    return new Response(error instanceof Error ? error.message : 'Evidence report failed.', { status });
  }
};
