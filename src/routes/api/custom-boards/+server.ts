import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addCustomBoard, listCustomBoards } from '#lib/server/custom-boards.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  url: z.string().trim().min(1).max(2048)
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ boards: listCustomBoards() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a board name and public HTTPS URL.' }, { status: 400 });
  try {
    return json({ ok: true, board: addCustomBoard(parsed.data) }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to save this board.' }, { status: 400 });
  }
};
