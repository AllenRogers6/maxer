import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listEmployerBoardDirectory, setEmployerBoardEnabled } from '#lib/server/employer-boards.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ boards: listEmployerBoardDirectory() });
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid board update.' }, { status: 400 }); }
  const parsed = z.object({ enabled: z.boolean() }).strict().safeParse(body);
  if (!parsed.success) return json({ error: 'Choose whether to enable or disable this employer board.' }, { status: 400 });
  try { return json({ ok: true, board: setEmployerBoardEnabled(params.id, parsed.data.enabled) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Employer board could not be updated.' }, { status: 409 }); }
};
