import type { RequestHandler } from './$types.js';
import { getResumeBuilderDocument } from '#lib/server/resume-builder-documents.js';
import { buildResumeDocumentBlocks, renderDocumentPdf } from '#lib/server/document-rendering.js';

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const document = getResumeBuilderDocument(params.id);
    if (!document) return new Response('Saved resume not found.', { status: 404 });
    const pdf = renderDocumentPdf(
      buildResumeDocumentBlocks(document.content, document.sections, document.design),
      document.title,
      document.template,
      undefined,
      document.design
    );
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(pdf.length),
        'content-disposition': 'inline; filename="resume-preview.pdf"',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store'
      }
    });
  } catch {
    return new Response('Saved resume preview could not be generated.', { status: 422 });
  }
};
