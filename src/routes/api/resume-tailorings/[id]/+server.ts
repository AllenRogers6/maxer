import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { getResumeTailoring, ResumeTailoringError, updateResumeTailoring } from '#lib/server/resume-tailorings.js';

const contentSchema = z.object({
  fullName: z.string().trim().min(1).max(90),
  email: z.string().trim().max(254).refine((value) => value === '' || z.email().safeParse(value).success),
  phone: z.string().trim().max(40),
  location: z.string().trim().max(100),
  targetTitle: z.string().trim().min(1).max(250),
  targetEmployer: z.string().trim().min(1).max(200),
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

const updateSchema = z.object({
  content: contentSchema,
  status: z.enum(['draft', 'confirmed']),
  expectedVersion: z.number().int().positive(),
  reviewed: z.boolean().optional(),
  changeNote: z.string().trim().max(200).optional()
}).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ tailoring: getResumeTailoring(params.id) }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Tailored resume could not be read.' }, { status: 500 });
  }
};

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Correct the tailored resume fields before saving.' }, { status: 400 });
  if (parsed.data.status === 'confirmed' && parsed.data.reviewed !== true) {
    return json({ error: 'Review the final tailored resume and explicitly confirm it before saving.' }, { status: 400 });
  }
  try {
    return json({ tailoring: updateResumeTailoring(params.id, parsed.data.content, parsed.data.status, parsed.data.expectedVersion, parsed.data.changeNote) });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Tailored resume could not be saved.' }, { status: 500 });
  }
};
