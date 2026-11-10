import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getSearchPreferences, updateSearchPreferences } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  locationLabel: z.string().trim().min(2).max(120),
  postalCode: z.string().trim().regex(/^\d{5}$/).nullable(),
  radiusMiles: z.number().int().min(1).max(150),
  employmentTypes: z.array(z.enum(['fulltime', 'parttime', 'internship', 'contract', 'temporary'])).min(1).max(5),
  includeRemote: z.boolean(),
  includeContract: z.boolean(),
  minimumPayCents: z.number().int().min(0).max(20000000).nullable()
});

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ preferences: getSearchPreferences() });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Check the location, radius, employment types, and minimum pay values.' }, { status: 400 });
  try {
    updateSearchPreferences(parsed.data);
    return json({ ok: true, preferences: getSearchPreferences() });
  } catch {
    return json({ error: 'Preferences could not be saved.' }, { status: 500 });
  }
};
