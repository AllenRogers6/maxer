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

const schema = z.object({
  format: z.enum(['pdf', 'docx', 'txt']),
  template: z.enum(['ats', 'modern', 'compact', 'executive']).optional().default('modern'),
  cjkLocale: z.enum(['ja', 'ko', 'zh-Hans', 'zh-Hant']).optional(),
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
  const text = [
    content.fullName,
    [content.email, content.phone, content.location].filter(Boolean).join(' | '),
    [content.targetTitle, content.targetEmployer].filter(Boolean).join(' · '),
    content.summary, content.skills, content.experience, content.education, content.certifications,
    content.projects, content.volunteerExperience, content.awards, content.languages,
    [content.linkedinUrl, content.portfolioUrl, content.githubUrl, content.otherLinks].filter(Boolean).join('\n')
  ].filter(Boolean).join('\n\n');
  try {
    return createDocumentDownload(parsed.data.format, content.fullName + '-resume', 'Resume', text, resumeExportBlocks(content), parsed.data.template, parsed.data.cjkLocale);
  } catch {
    return json({ error: 'Resume could not be generated.' }, { status: 422 });
  }
};
