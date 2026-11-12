import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { deleteSearchPreset, loadSearchPreset } from '#lib/server/search-presets.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try { return json({ ok: true, preferences: loadSearchPreset(params.id) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Preset could not be loaded.' }, { status: 404 }); }
};
export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return deleteSearchPreset(params.id) ? json({ ok: true }) : json({ error: 'Preset was not found.' }, { status: 404 });
};
