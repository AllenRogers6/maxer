import { json } from '@sveltejs/kit';
import { markOnboardingComplete } from '#lib/server/onboarding.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  markOnboardingComplete();
  return json({ ok: true });
};
