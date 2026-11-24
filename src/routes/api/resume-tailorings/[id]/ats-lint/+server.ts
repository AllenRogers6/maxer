import type { RequestHandler } from './$types.js';
import { getResumeTailoring, ResumeTailoringError } from '#lib/server/resume-tailorings.js';
import { lintResumeTailoringPdf } from '#lib/server/resume-preparation.js';

export const GET: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return Response.json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const tailoring = getResumeTailoring(params.id);
    const report = await lintResumeTailoringPdf(tailoring);
    return Response.json({ report, stale: tailoring.stale }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    const status = error instanceof ResumeTailoringError ? error.status
      : error instanceof Error && error.message.includes('Confirm this tailored resume') ? 409 : 500;
    return Response.json({ error: error instanceof Error ? error.message : 'ATS check failed.' }, { status });
  }
};
