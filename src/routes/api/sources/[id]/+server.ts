import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { deleteSourceConfiguration, updateSourceEnabled } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ enabled: z.boolean() });

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'A valid enabled state is required.' }, { status: 400 });
  try {
    if (!updateSourceEnabled(params.id, parsed.data.enabled)) return json({ error: 'Source was not found.' }, { status: 404 });
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Source update failed.' }, { status: 400 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!deleteSourceConfiguration(params.id)) return json({ error: 'Source was not found.' }, { status: 404 });
  return json({ ok: true });
};
