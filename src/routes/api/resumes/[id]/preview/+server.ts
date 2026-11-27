import type { RequestHandler } from './$types.js';
import { getResumeDocument, extractResumeProfile, ResumeStorageError } from '#lib/server/resumes.js';
import { buildResumeDocumentBlocks, renderDocumentPdf } from '#lib/server/document-rendering.js';
import type { TailoredResumeContent } from '#lib/server/resume-tailorings.js';

export const GET: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const stored = getResumeDocument(params.id);
    if (!stored) return new Response('Stored resume not found.', { status: 404 });
    if (stored.document.contentType === 'application/pdf') {
      return new Response(new Uint8Array(stored.bytes), {
        headers: {
          'content-type': 'application/pdf',
          'content-length': String(stored.bytes.length),
          'content-disposition': 'inline; filename="uploaded-resume-preview.pdf"',
          'x-content-type-options': 'nosniff',
          'cache-control': 'private, no-store'
        }
      });
    }
    const extraction = await extractResumeProfile(params.id);
    const profile = extraction.profile as TailoredResumeContent;
    const pdf = renderDocumentPdf(buildResumeDocumentBlocks(profile), stored.document.filename, 'modern');
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(pdf.length),
        'content-disposition': 'inline; filename="uploaded-resume-preview.pdf"',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store'
      }
    });
  } catch (error) {
    const status = error instanceof ResumeStorageError ? error.status : 422;
    return new Response('Uploaded resume preview could not be generated.', { status });
  }
};
