import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createResumeBuilderSectionsSchema, resumeBuilderContentSchema } from '#lib/server/resume-content-schema.js';
import type { RequestHandler } from './$types.js';
import { listResumeBuilderDocuments, saveResumeBuilderDocument, ResumeBuilderDocumentError } from '#lib/server/resume-builder-documents.js';
import { CV_TEMPLATES } from '#lib/server/document-rendering.js';
import { resumeDesignOptionsSchema } from '#lib/server/resume-builder-designs.js';

const contentSchema = resumeBuilderContentSchema.superRefine((content, context) => {
  if (JSON.stringify(content).length > 60000) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Resume content exceeds the saved-document limit.' });
  }
});

const sectionsSchema = createResumeBuilderSectionsSchema(40).superRefine((sections, context) => {
  if (JSON.stringify(sections).length > 40000) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Resume sections exceed the saved-document limit.' });
  }
});

const cvTemplateIds = new Set<string>(CV_TEMPLATES.map(({ id }) => id));

const schema = z.object({
  id: z.string().uuid().optional(),
  expectedVersion: z.number().int().min(1).optional(),
  title: z.string().trim().min(1).max(180),
  content: contentSchema,
  sections: sectionsSchema,
  template: z.enum(['ats', 'modern', 'compact', 'executive', 'sidebar', 'minimal', 'serif', 'bold', 'timeline', 'custom', 'academic', 'research', 'faculty', 'international', 'scholar', 'comprehensive', 'cv-custom']),
  design: resumeDesignOptionsSchema,
  sourceKind: z.enum(['profile', 'uploaded', 'tailoring']).default('profile'),
  sourceId: z.string().uuid().nullable().default(null)
}).strict().superRefine((value, context) => {
  const isCvDocument = value.title.startsWith('CV · ');
  if (isCvDocument !== cvTemplateIds.has(value.template)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['template'],
      message: isCvDocument
        ? 'Choose an academic CV template for CV Studio.'
        : 'Choose a Resume Studio template for a resume document.'
    });
  }
  if (value.id && value.expectedVersion === undefined) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['expectedVersion'], message: 'A version is required when updating a saved resume.' });
  }
  if (value.sourceKind === 'profile' && value.sourceId !== null) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['sourceId'], message: 'Profile-based resumes cannot reference an imported document or job tailoring.' });
  }
});

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const studioKind = url.searchParams.get('studioKind') ?? 'resume';
  if (studioKind !== 'resume' && studioKind !== 'cv') return json({ error: 'Invalid document studio.' }, { status: 400 });
  try {
    const documents = listResumeBuilderDocuments().filter((document) =>
      document.title.startsWith('CV · ') === (studioKind === 'cv')
    );
    return json({ documents }, { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return json({ error: 'Saved documents could not be read.' }, { status: 500 });
  }
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid saved resume data.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Correct the resume content and design before saving.' }, { status: 400 });
  const value = parsed.data;
  try {
    const document = saveResumeBuilderDocument({
      ...(value.id ? { id: value.id } : {}),
      ...(value.id && value.expectedVersion !== undefined ? { expectedVersion: value.expectedVersion } : {}),
      title: value.title,
      content: value.content,
      sections: value.sections.map(({ content: sectionContent, ...section }) =>
        sectionContent === undefined ? section : { ...section, content: sectionContent }
      ),
      template: value.template,
      design: value.design,
      sourceKind: value.sourceKind,
      sourceId: value.sourceId
    });
    return json({ document }, { status: value.id ? 200 : 201 });
  } catch (error) {
    if (error instanceof ResumeBuilderDocumentError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Resume could not be saved to your local library.' }, { status: 500 });
  }
};
