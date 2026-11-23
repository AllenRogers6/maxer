import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { confirmResumeProfile, extractResumeProfile, ResumeStorageError } from '#lib/server/resumes.js';
import { ResumeParsingError } from '#lib/server/resume-parsing-errors.js';
import { getSearchPreferences, updateSearchPreferences } from '#lib/server/jobs.js';

const profileSchema = z.object({
  fullName: z.string().trim().max(90),
  email: z.string().trim().max(254).refine((value) => value === '' || z.email().safeParse(value).success),
  phone: z.string().trim().max(40),
  phoneCountry: z.string().trim().max(100).optional().default(''),
  firstName: z.string().trim().max(90).optional().default(''),
  middleName: z.string().trim().max(90).optional().default(''),
  middleInitial: z.string().trim().max(5).optional().default(''),
  lastName: z.string().trim().max(90).optional().default(''),
  nameSuffix: z.string().trim().max(20).optional().default(''),
  location: z.string().trim().max(100),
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
  languages: z.string().trim().max(3000).optional().default(''),
  applicationSource: z.string().trim().max(120).optional().default('')
}).strict();

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const extraction = await extractResumeProfile(params.id);
    return json({ extraction });
  } catch (error) {
    if (error instanceof ResumeStorageError || error instanceof ResumeParsingError) {
      return json({ error: error.message }, { status: error.status });
    }
    return json({ error: 'Resume could not be parsed locally.' }, { status: 422 });
  }
};

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid profile data.' }, { status: 400 });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !('reviewed' in body) || body.reviewed !== true) {
    return json({ error: 'Review the complete profile and explicitly confirm it before saving.' }, { status: 400 });
  }
  const profileData = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'reviewed'));
  const parsed = profileSchema.safeParse(profileData);
  if (!parsed.success) return json({ error: 'Correct the extracted fields before confirming the profile.' }, { status: 400 });
  try {
    const profile = confirmResumeProfile(params.id, parsed.data);
    updateSearchPreferences(getSearchPreferences());
    return json({ ok: true, profile, confirmed: true });
  } catch (error) {
    if (error instanceof ResumeStorageError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'The confirmed profile could not be saved.' }, { status: 500 });
  }
};
