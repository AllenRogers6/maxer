import { createHash } from 'node:crypto';
import type { RequestHandler } from './$types.js';
import { recordApplicationDocumentExport } from '#lib/server/application-document-exports.js';
import {
  getResumeTailoring,
  getResumeTailoringRevision,
  renderTailoredResumeText,
  ResumeTailoringError
} from '#lib/server/resume-tailorings.js';
import { createDocumentDownload, resumeExportBlocks } from '#lib/server/document-export.js';
import { isPdfCjkLocale, type ResumeTemplate } from '#lib/server/document-rendering.js';

export const GET: RequestHandler = async ({ locals, params, url }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  const cjkLocaleValues = url.searchParams.getAll('cjkLocale');
  if (cjkLocaleValues.length > 1 ||
      (cjkLocaleValues.length === 1 && cjkLocaleValues[0] !== 'auto' && !isPdfCjkLocale(cjkLocaleValues[0]!))) {
    return new Response('Choose a supported CJK regional glyph style.', { status: 400 });
  }
  const cjkLocaleValue = cjkLocaleValues[0];
  const cjkLocale = cjkLocaleValue && isPdfCjkLocale(cjkLocaleValue) ? cjkLocaleValue : undefined;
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
    const format = url.searchParams.get('format') ?? 'txt';
    const response = createDocumentDownload(
      format,
      title + '-resume',
      title + ' resume',
      renderTailoredResumeText(tailoring),
      resumeExportBlocks(tailoring.content),
      templateValue as ResumeTemplate,
      cjkLocale
    );
    if (response.ok && ['txt', 'pdf', 'docx'].includes(format)) {
      const bytes = Buffer.from(await response.clone().arrayBuffer());
      recordApplicationDocumentExport({
        documentType: 'resume_tailoring',
        documentId: tailoring.id,
        documentVersion: tailoring.version,
        format: format as 'txt' | 'pdf' | 'docx',
        fileSha256: createHash('sha256').update(bytes).digest('hex'),
        byteLength: bytes.length
      });
    }
    return response;
  } catch (error) {
    const status = error instanceof ResumeTailoringError ? error.status : 500;
    return new Response(error instanceof Error ? error.message : 'Export failed.', { status });
  }
};
