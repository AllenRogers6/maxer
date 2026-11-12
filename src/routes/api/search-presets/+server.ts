import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createSearchPreset, listSearchPresets } from '#lib/server/search-presets.js';
import { getSearchPreferences } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ presets: listSearchPresets(), preferences: getSearchPreferences() });
};
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid preset request.' }, { status: 400 }); }
  const parsed = z.object({ name: z.string().trim().min(1).max(80) }).strict().safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a preset name between 1 and 80 characters.' }, { status: 400 });
  try { return json({ ok: true, preset: createSearchPreset(parsed.data.name) }, { status: 201 }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Preset could not be saved.' }, { status: 409 }); }
};
