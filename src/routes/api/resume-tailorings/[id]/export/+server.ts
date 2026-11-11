import type { RequestHandler } from './$types.js';
import { getResumeTailoring, renderTailoredResumeText, ResumeTailoringError } from '#lib/server/resume-tailorings.js';

function filename(value: string): string {
  return value.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'resume';
}

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const tailoring = getResumeTailoring(params.id);
    const content = renderTailoredResumeText(tailoring);
    return new Response(content, {
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': 'attachment; filename="' + filename(tailoring.content.targetTitle) + '-resume.txt"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  } catch (error) {
    const status = error instanceof ResumeTailoringError ? error.status : 500;
    return new Response(error instanceof Error ? error.message : 'Export failed.', { status });
  }
};
