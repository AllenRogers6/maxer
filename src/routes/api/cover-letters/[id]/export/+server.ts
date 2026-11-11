import type { RequestHandler } from './$types.js';
import { CoverLetterError, getCoverLetter, renderCoverLetterText } from '#lib/server/cover-letters.js';

function filename(value: string): string {
  return value.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'cover-letter';
}

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const letter = getCoverLetter(params.id);
    return new Response(renderCoverLetterText(letter), {
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': 'attachment; filename="' + filename(letter.jobTitle) + '-cover-letter.txt"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  } catch (error) {
    const status = error instanceof CoverLetterError ? error.status : 500;
    return new Response(error instanceof Error ? error.message : 'Export failed.', { status });
  }
};
