import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { getSearchPreferences, updateSearchPreferences } from '#lib/server/jobs.js';
import { markOnboardingComplete } from '#lib/server/onboarding.js';
import { confirmResumeProfile, ResumeStorageError, updateConfirmedResumeProfile } from '#lib/server/resumes.js';

const profileSchema = z.object({
  fullName: z.string().trim().min(1).max(90),
  email: z.string().trim().max(254).refine((value) => value === '' || z.email().safeParse(value).success),
  phone: z.string().trim().max(40),
  location: z.string().trim().max(100),
  summary: z.string().trim().max(5000),
  skills: z.string().trim().max(5000),
  experience: z.string().trim().max(12000),
  education: z.string().trim().max(8000),
  certifications: z.string().trim().max(8000),
  city: z.string().trim().max(100),
  state: z.string().trim().max(100),
  postalCode: z.string().trim().max(24),
  country: z.string().trim().max(100),
  linkedinUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)),
  portfolioUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)),
  githubUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)),
  otherLinks: z.string().trim().max(5000),
  projects: z.string().trim().max(12000),
  volunteerExperience: z.string().trim().max(8000),
  awards: z.string().trim().max(5000),
  languages: z.string().trim().max(3000),
  applicationSource: z.string().trim().max(120)
}).strict();

const preferencesSchema = z.object({
  locationLabel: z.string().trim().min(2).max(120),
  postalCode: z.string().regex(/^\d{5}$/).nullable(),
  radiusMiles: z.number().int().min(1).max(150),
  employmentTypes: z.array(z.enum(['fulltime', 'parttime', 'internship', 'contract', 'temporary'])).min(1).max(5),
  includeRemote: z.boolean(),
  preferredWorkArrangement: z.enum(['any', 'remote', 'hybrid', 'onsite']),
  includeContract: z.boolean(),
  minimumPayCents: z.number().int().min(0).max(20_000_000).nullable(),
  targetTitles: z.array(z.string().trim().min(1).max(80)).max(10),
  requiredKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  preferredKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  excludedKeywords: z.array(z.string().trim().min(1).max(60)).max(30),
  preferredIndustries: z.array(z.enum(['healthcare','technology','finance','education','retail','logistics','manufacturing','hospitality','construction','government','professional_services','cleaning_facilities'])).max(12),
  preferredShifts: z.array(z.enum(['day','evening','overnight','weekend','flexible'])).max(5),
  maxCommuteMinutes: z.number().int().min(5).max(180)
}).strict();

const schema = z.object({
  profile: profileSchema,
  preferences: preferencesSchema,
  resumeId: z.string().uuid().nullable(),
  reviewed: z.literal(true)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid onboarding data.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Review the required details and correct any invalid job preferences.' }, { status: 400 });

  try {
    const { profile, preferences, resumeId } = parsed.data;
    if (resumeId) confirmResumeProfile(resumeId, profile);
    else updateConfirmedResumeProfile(profile);

    updateSearchPreferences({ ...getSearchPreferences(), ...preferences });
    markOnboardingComplete();
    return json({ ok: true, completed: true });
  } catch (error) {
    if (error instanceof ResumeStorageError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Your onboarding details could not be saved locally.' }, { status: 500 });
  }
};
