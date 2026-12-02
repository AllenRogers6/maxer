import { createHash } from 'node:crypto';
import type { RequestHandler } from './$types.js';
import { recordApplicationDocumentExport } from '#lib/server/application-document-exports.js';
import {
  CoverLetterError,
  getCoverLetter,
  getCoverLetterRevision,
  renderCoverLetterText
} from '#lib/server/cover-letters.js';
import { createDocumentDownload, coverLetterExportBlocks } from '#lib/server/document-export.js';
import { isPdfCjkLocale } from '#lib/server/document-rendering.js';

export const GET: RequestHandler = async ({ locals, params, url }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  const cjkLocaleValues = url.searchParams.getAll('cjkLocale');
  const [cjkLocaleValue] = cjkLocaleValues;
  if (cjkLocaleValues.length > 1 ||
      (cjkLocaleValues.length === 1 && cjkLocaleValue !== 'auto' &&
        (!cjkLocaleValue || !isPdfCjkLocale(cjkLocaleValue)))) {
    return new Response('Choose a supported CJK regional glyph style.', { status: 400 });
  }
  const cjkLocale = cjkLocaleValue && isPdfCjkLocale(cjkLocaleValue) ? cjkLocaleValue : undefined;
  try {
    const versionValue = url.searchParams.get('version');
    if (versionValue !== null && !/^[1-9]\d{0,5}$/.test(versionValue)) {
      return new Response('A valid confirmed version is required.', { status: 400 });
    }
    const letter = versionValue === null
      ? getCoverLetter(params.id)
      : getCoverLetterRevision(params.id, Number(versionValue));
    if (letter.status !== 'confirmed') return new Response('Only confirmed cover-letter versions can be exported.', { status: 409 });
    const format = url.searchParams.get('format') ?? 'txt';
    const response = createDocumentDownload(
      format,
      letter.jobTitle + '-cover-letter',
      letter.content.subject,
      renderCoverLetterText(letter),
      coverLetterExportBlocks(letter.content),
      'modern',
      cjkLocale
    );
    if (response.ok && ['txt', 'pdf', 'docx'].includes(format)) {
      const bytes = Buffer.from(await response.clone().arrayBuffer());
      recordApplicationDocumentExport({
        documentType: 'cover_letter',
        documentId: letter.id,
        documentVersion: letter.version,
        format: format as 'txt' | 'pdf' | 'docx',
        fileSha256: createHash('sha256').update(bytes).digest('hex'),
        byteLength: bytes.length
      });
    }
    return response;
  } catch (error) {
    const status = error instanceof CoverLetterError ? error.status : 500;
    return new Response(error instanceof Error ? error.message : 'Export failed.', { status });
  }
};
