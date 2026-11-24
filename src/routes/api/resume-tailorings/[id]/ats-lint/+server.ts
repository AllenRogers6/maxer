import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { createDocumentDownload, resumeExportBlocks } from '#lib/server/document-export.js';
import { renderDocumentText, type ResumeTemplate } from '#lib/server/document-rendering.js';
import { ResumeTailoringError, getResumeTailoring } from '#lib/server/resume-tailorings.js';
import { lintAtsPdf, ResumePreparationError } from '#lib/server/resume-preparation.js';

export const GET: RequestHandler = async ({ locals, params, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const templateValue = url.searchParams.get('template') ?? 'ats';
  if (!['ats', 'modern', 'compact', 'executive'].includes(templateValue)) {
    return json({ error: 'Choose a supported resume template.' }, { status: 400 });
  }
  try {
    const tailoring = getResumeTailoring(params.id);
    const blocks = resumeExportBlocks(tailoring.content);
    const sourceText = renderDocumentText(blocks);
    const title = tailoring.content.targetTitle || tailoring.jobTitle;
    const response = createDocumentDownload('pdf', title + '-resume', title + ' resume', sourceText, blocks, templateValue as ResumeTemplate);
    if (!response.ok) return json({ error: 'The PDF could not be generated for linting.' }, { status: response.status });
    const pdfBytes = Buffer.from(await response.arrayBuffer());
    return json({ template: templateValue, report: await lintAtsPdf(sourceText, pdfBytes) }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    const status = cause instanceof ResumeTailoringError || cause instanceof ResumePreparationError ? cause.status : 500;
    return json({ error: cause instanceof Error ? cause.message : 'ATS compatibility check failed.' }, { status });
  }
};
