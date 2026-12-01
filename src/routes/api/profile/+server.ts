import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { getConfirmedResumeProfile, updateConfirmedResumeProfile } from '#lib/server/resumes.js';

const profileSchema = z.object({
  fullName: z.string().trim().min(1).max(90),
  email: z.string().trim().max(254).refine((value) => value === '' || z.email().safeParse(value).success),
  phone: z.string().trim().max(40),
  phoneCountry: z.string().trim().max(100).default(''),
  firstName: z.string().trim().max(90).default(''),
  middleName: z.string().trim().max(90).default(''),
  middleInitial: z.string().trim().max(5).default(''),
  lastName: z.string().trim().max(90).default(''),
  nameSuffix: z.string().trim().max(20).default(''),
  location: z.string().trim().max(100),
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
  languages: z.string().trim().max(3000).default(''),
  applicationSource: z.string().trim().max(120).default('')
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const profile = getConfirmedResumeProfile();
    return json({ profile, persisted: Boolean(profile) }, { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return json({ error: 'The confirmed local profile could not be read.' }, { status: 500 });
  }
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid profile data.' }, { status: 400 }); }
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !('reviewed' in body) || body.reviewed !== true) {
    return json({ error: 'Review the complete profile and explicitly confirm it before saving.' }, { status: 400 });
  }
  const parsed = profileSchema.safeParse(Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'reviewed')));
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => {
      const field = issue.path.length ? issue.path.join('.') : 'profile';
      return field + ': ' + issue.message;
    });
    return json({ error: 'Correct these profile fields before saving: ' + fields.join('; ') }, { status: 400 });
  }
  try {
    updateConfirmedResumeProfile(parsed.data);
    const profile = getConfirmedResumeProfile();
    if (!profile) throw new Error('The saved profile could not be read back.');
    return json({ ok: true, profile, confirmed: true, persisted: true }, { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return json({ error: 'The profile save could not be verified. Reload the page and check the confirmed profile before retrying.' }, { status: 500 });
  }
};
