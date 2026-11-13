import type { RequestHandler } from './$types.js';
import {
  getResumeTailoring,
  getResumeTailoringRevision,
  renderTailoredResumeText,
  ResumeTailoringError
} from '#lib/server/resume-tailorings.js';
import { createDocumentDownload, resumeExportBlocks } from '#lib/server/document-export.js';
import type { ResumeTemplate } from '#lib/server/document-rendering.js';

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  try {
    const versionValue = url.searchParams.get('version');
    if (versionValue !== null && !/^[1-9]\d{0,5}$/.test(versionValue)) {
      return new Response('A valid confirmed version is required.', { status: 400 });
    }
    const tailoring = versionValue === null
      ? getResumeTailoring(params.id)
      : getResumeTailoringRevision(params.id, Number(versionValue));
    if (tailoring.status !== 'confirmed') return new Response('Only confirmed resume versions can be exported.', { status: 409 });
    const title = tailoring.content.targetTitle || tailoring.jobTitle;
    const templateValue = url.searchParams.get('template') ?? 'modern';
    if (!['ats', 'modern', 'compact', 'executive'].includes(templateValue)) return new Response('Choose a supported resume template.', { status: 400 });
    return createDocumentDownload(
      url.searchParams.get('format') ?? 'txt',
      title + '-resume',
      title + ' resume',
      renderTailoredResumeText(tailoring),
      resumeExportBlocks(tailoring.content),
      templateValue as ResumeTemplate
    );
  } catch (error) {
    const status = error instanceof ResumeTailoringError ? error.status : 500;
    return new Response(error instanceof Error ? error.message : 'Export failed.', { status });
  }
};
