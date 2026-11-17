import type { RequestHandler } from './$types.js';
import {
  CoverLetterError,
  getCoverLetter,
  getCoverLetterRevision,
  renderCoverLetterText
} from '#lib/server/cover-letters.js';
import { createDocumentDownload, coverLetterExportBlocks } from '#lib/server/document-export.js';

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const versionValue = url.searchParams.get('version');
    if (versionValue !== null && !/^[1-9]\d{0,5}$/.test(versionValue)) {
      return new Response('A valid confirmed version is required.', { status: 400 });
    }
    const letter = versionValue === null
      ? getCoverLetter(params.id)
      : getCoverLetterRevision(params.id, Number(versionValue));
    if (letter.status !== 'confirmed') return new Response('Only confirmed cover-letter versions can be exported.', { status: 409 });
    return createDocumentDownload(
      url.searchParams.get('format') ?? 'txt',
      letter.jobTitle + '-cover-letter',
      letter.content.subject,
      renderCoverLetterText(letter),
      coverLetterExportBlocks(letter.content)
    );
  } catch (error) {
    const status = error instanceof CoverLetterError ? error.status : 500;
    return new Response(error instanceof Error ? error.message : 'Export failed.', { status });
  }
};
