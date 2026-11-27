import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { createDocumentDownload, resumeExportBlocks } from '#lib/server/document-export.js';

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
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  postalCode: z.string().trim().max(24).optional().default(''),
  country: z.string().trim().max(100).optional().default(''),
  linkedinUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).optional().default(''),
  portfolioUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).optional().default(''),
  githubUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).optional().default(''),
  otherLinks: z.string().trim().max(5000).optional().default(''),
  projects: z.string().trim().max(12000).optional().default(''),
  volunteerExperience: z.string().trim().max(8000).optional().default(''),
  awards: z.string().trim().max(5000).optional().default(''),
  languages: z.string().trim().max(3000).optional().default('')
}).strict();

const sectionsSchema = z.array(z.object({
  id: z.string().regex(/^(summary|skills|experience|education|certifications|projects|volunteer|awards|languages|links|custom-[a-z0-9-]{1,40})$/),
  title: z.string().trim().min(1).max(80),
  visible: z.boolean(),
  content: z.string().max(10000).optional()
}).strict()).max(20).superRefine((sections, context) => {
  const seen = new Set<string>();
  sections.forEach((section, index) => {
    if (seen.has(section.id)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'id'], message: 'Resume section identifiers must be unique.' });
    }
    seen.add(section.id);
    if (!section.id.startsWith('custom-') && section.content !== undefined) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'content'], message: 'Only custom sections accept custom content.' });
    }
  });
});

const designSchema = z.object({
  accentColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  titleColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  bodyColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  bodySize: z.number().min(7.5).max(12),
  headingSize: z.number().min(9).max(15),
  titleSize: z.number().min(18).max(34).optional().default(24),
  subtitleSize: z.number().min(7).max(13).optional().default(9),
  margin: z.number().min(32).max(72),
  spacing: z.enum(['compact', 'normal', 'relaxed']),
  lineSpacing: z.number().min(1.1).max(1.9).optional().default(1.42),
  paragraphSpacing: z.number().min(0).max(12).optional().default(5),
  pageSize: z.enum(['letter', 'a4']).optional().default('letter'),
  headerStyle: z.enum(['plain', 'rule', 'banner']).optional().default('rule'),
  headingCase: z.enum(['uppercase', 'title']).optional().default('uppercase'),
  titleAlignment: z.enum(['left', 'center']),
  headingRule: z.boolean(),
  showPageNumbers: z.boolean().optional().default(true)
}).strict();

const schema = z.object({
  format: z.enum(['pdf', 'docx', 'txt']),
  template: z.enum(['ats', 'modern', 'compact', 'executive', 'sidebar', 'minimal', 'serif', 'bold', 'timeline']).optional().default('modern'),
  cjkLocale: z.enum(['ja', 'ko', 'zh-Hans', 'zh-Hant']).optional(),
  sections: sectionsSchema.optional(),
  design: designSchema.optional(),
  content: contentSchema
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return new Response('Authentication required.', { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid resume data.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Correct the resume content before exporting.' }, { status: 400 });
  const content = parsed.data.content;
  const sections = parsed.data.sections?.map(({ content: sectionContent, ...section }) =>
    sectionContent === undefined ? section : { ...section, content: sectionContent }
  );
  const text = [
    content.fullName,
    [content.email, content.phone, content.location].filter(Boolean).join(' | '),
    [content.targetTitle, content.targetEmployer].filter(Boolean).join(' · '),
    content.summary, content.skills, content.experience, content.education, content.certifications,
    content.projects, content.volunteerExperience, content.awards, content.languages,
    [content.linkedinUrl, content.portfolioUrl, content.githubUrl, content.otherLinks].filter(Boolean).join('\n')
  ].filter(Boolean).join('\n\n');
  try {
    return createDocumentDownload(
      parsed.data.format,
      content.fullName + '-resume',
      'Resume',
      text,
      resumeExportBlocks(content, sections),
      parsed.data.template,
      parsed.data.cjkLocale,
      parsed.data.design
    );
  } catch {
    return json({ error: 'Resume could not be generated.' }, { status: 422 });
  }
};
