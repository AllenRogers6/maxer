import type { RequestHandler } from './$types.js';
import { getResumeTailoring, ResumeTailoringError } from '#lib/server/resume-tailorings.js';
import { resumeExportBlocks } from '#lib/server/document-export.js';
import { renderDocumentPdf, type ResumeTemplate } from '#lib/server/document-rendering.js';

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const tailoring = getResumeTailoring(params.id);
    const title = tailoring.content.targetTitle || tailoring.jobTitle;
    const template = (tailoring.analysis.template ?? 'modern') as ResumeTemplate;
    const pdf = renderDocumentPdf(resumeExportBlocks(tailoring.content), title + ' resume', template);
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(pdf.length),
        'content-disposition': 'inline; filename="tailored-resume-preview.pdf"',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store'
      }
    });
  } catch (error) {
    return new Response(error instanceof ResumeTailoringError ? error.message : 'Tailored resume preview could not be generated.', {
      status: error instanceof ResumeTailoringError ? error.status : 422
    });
  }
};
