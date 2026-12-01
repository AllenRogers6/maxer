import { redirect } from '@sveltejs/kit';
import { getConfirmedResumeProfile, extractResumeProfile } from '#lib/server/resumes.js';
import { getResumeBuilderDocument } from '#lib/server/resume-builder-documents.js';
import { listResumeBuilderDesigns } from '#lib/server/resume-builder-designs.js';
import { getResumeTailoring } from '#lib/server/resume-tailorings.js';
import { getDatabase } from '#lib/server/db/index.js';
import { getAiProviderInfo } from '#lib/server/ai-document-assistance.js';
import { getLocalAiSettings } from '#lib/server/local-ai.js';
import type { PageServerLoad } from './$types.js';
import type { ExtractedResumeProfile } from '#lib/server/resume-parsing.js';

export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const documentIds = url.searchParams.getAll('document');
  const sourceIds = url.searchParams.getAll('source');
  const tailoringIds = url.searchParams.getAll('tailoring');
  if (documentIds.length > 1 || sourceIds.length > 1 || tailoringIds.length > 1 ||
      [documentIds.length, sourceIds.length, tailoringIds.length].filter(Boolean).length > 1) {
    throw redirect(303, '/resumes');
  }

  let studioMode: 'resume' | 'cv' = url.searchParams.get('mode') === 'cv' ? 'cv' : 'resume';
  let profile = getConfirmedResumeProfile();
  let initialContent: Record<string, string> | undefined;
  let initialSections: Array<{ id: string; title: string; visible: boolean; content?: string }> | undefined;
  let initialDesign: Record<string, string | number | boolean> | undefined;
  let initialTemplate: string = studioMode === 'cv' ? 'academic' : 'modern';
  let savedDocumentId = '';
  let savedDocumentVersion = 0;
  let sourceKind: 'profile' | 'uploaded' | 'tailoring' = 'profile';
  let sourceId: string | null = null;
  let sourceLabel = 'Confirmed local profile';

  if (documentIds[0]) {
    const document = getResumeBuilderDocument(documentIds[0]);
    if (!document) throw redirect(303, '/resumes');
    studioMode = document.title.startsWith('CV · ') ? 'cv' : 'resume';
    profile = { ...document.content } as unknown as ExtractedResumeProfile;
    initialContent = { ...document.content } as unknown as Record<string, string>;
    initialSections = document.sections.map((section) => ({ ...section }));
    initialDesign = { ...document.design } as Record<string, string | number | boolean>;
    const legacyCvTemplates: Record<string, string> = {
      serif: 'academic',
      minimal: 'research',
      executive: 'faculty',
      ats: 'international',
      modern: 'scholar',
      compact: 'comprehensive',
      custom: 'cv-custom'
    };
    initialTemplate = studioMode === 'cv'
      ? legacyCvTemplates[document.template] ?? document.template
      : document.template;
    savedDocumentId = document.id;
    savedDocumentVersion = document.version;
    sourceKind = document.sourceKind;
    sourceId = document.sourceId;
    sourceLabel = document.title;
  } else if (sourceIds[0]) {
    try {
      const extraction = await extractResumeProfile(sourceIds[0]);
      profile = extraction.profile;
      sourceKind = 'uploaded';
      sourceId = sourceIds[0];
      sourceLabel = 'Imported resume · ' + extraction.format;
    } catch {
      throw redirect(303, '/resumes');
    }
  } else if (tailoringIds[0]) {
    try {
      const tailoring = getResumeTailoring(tailoringIds[0]);
      profile = { ...tailoring.content } as unknown as ExtractedResumeProfile;
      initialContent = { ...tailoring.content } as unknown as Record<string, string>;
      sourceKind = 'tailoring';
      sourceId = tailoring.id;
      sourceLabel = 'Editable copy · ' + tailoring.jobTitle + ' at ' + tailoring.employerName;
    } catch {
      throw redirect(303, '/resumes');
    }
  }

  if (!profile) throw redirect(303, '/resumes');
  const ai = getAiProviderInfo();
  const aiJobContextEnabled = getLocalAiSettings().includeJobDescription;
  const jobOptions = getDatabase().sqlite.prepare(
    'SELECT j.id, j.title, j.employer_name AS employerName, COALESCE(a.status, d.state, \'saved\') AS status ' +
    'FROM job_postings j LEFT JOIN applications a ON a.job_posting_id = j.id ' +
    'LEFT JOIN job_dispositions d ON d.job_posting_id = j.id ' +
    'WHERE a.id IS NOT NULL OR d.state IN (\'saved\', \'applied\') ' +
    'ORDER BY COALESCE(a.updated_at, d.updated_at) DESC LIMIT 50'
  ).all() as Array<{ id: string; title: string; employerName: string; status: string }>;
  return {
    profile,
    studioMode,
    initialContent,
    initialSections,
    initialDesign,
    initialTemplate,
    savedDocumentId,
    savedDocumentVersion,
    sourceKind,
    sourceId,
    sourceLabel,
    ai: { provider: ai.label, available: ai.available, jobContextEnabled: aiJobContextEnabled },
    savedDesigns: listResumeBuilderDesigns(studioMode),
    jobOptions
  };
};
