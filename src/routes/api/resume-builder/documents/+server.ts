import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { listResumeBuilderDocuments, saveResumeBuilderDocument, ResumeBuilderDocumentError } from '#lib/server/resume-builder-documents.js';
import { CV_TEMPLATES } from '#lib/server/document-rendering.js';
import { resumeDesignOptionsSchema } from '#lib/server/resume-builder-designs.js';

const contentSchema = z.object({
  fullName: z.string().trim().min(1).max(90),
  email: z.string().trim().max(254),
  phone: z.string().trim().max(40),
  location: z.string().trim().max(100),
  targetTitle: z.string().trim().max(250),
  targetEmployer: z.string().trim().max(250),
  summary: z.string().trim().max(5000),
  skills: z.string().trim().max(5000),
  experience: z.string().trim().max(12000),
  education: z.string().trim().max(8000),
  certifications: z.string().trim().max(8000),
  city: z.string().trim().max(100).default(''),
  state: z.string().trim().max(100).default(''),
  postalCode: z.string().trim().max(24).default(''),
  country: z.string().trim().max(100).default(''),
  linkedinUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).default(''),
  portfolioUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).default(''),
  githubUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).default(''),
  otherLinks: z.string().trim().max(5000).default(''),
  projects: z.string().trim().max(12000).default(''),
  volunteerExperience: z.string().trim().max(8000).default(''),
  awards: z.string().trim().max(5000).default(''),
  languages: z.string().trim().max(3000).default('')
}).strict().superRefine((content, context) => {
  if (JSON.stringify(content).length > 60000) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Resume content exceeds the saved-document limit.' });
  }
});

const sectionsSchema = z.array(z.object({
  id: z.string().regex(/^(summary|skills|experience|education|certifications|projects|volunteer|awards|languages|links|custom-[a-z0-9-]{1,40})$/),
  title: z.string().trim().min(1).max(80),
  visible: z.boolean(),
  content: z.string().max(10000).optional()
}).strict()).max(40).superRefine((sections, context) => {
  const seen = new Set<string>();
  sections.forEach((section, index) => {
    if (seen.has(section.id)) context.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'id'], message: 'Resume section identifiers must be unique.' });
    seen.add(section.id);
    if (!section.id.startsWith('custom-') && section.content !== undefined) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'content'], message: 'Only custom sections accept custom content.' });
    }
  });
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
