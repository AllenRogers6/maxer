import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { getConfirmedResumeProfile, updateConfirmedResumeProfile } from '#lib/server/resumes.js';
import { confirmedResumeProfileSchema as profileSchema } from '#lib/server/resume-profile-schema.js';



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
