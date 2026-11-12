import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listApplicationAnswerDrafts, saveApplicationAnswerDraft } from '#lib/server/application-automation.js';
import { getDatabase } from '#lib/server/db/index.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  questionKey: z.string().min(1).max(160),
  answer: z.string().max(10000),
  reviewed: z.boolean()
}).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!getDatabase().sqlite.prepare('SELECT 1 FROM applications WHERE id = ?').get(params.id)) return json({ error: 'Application not found.' }, { status: 404 });
  try { return json({ drafts: listApplicationAnswerDrafts(params.id) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Unlock the vault to view saved answers.' }, { status: 423 }); }
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid answer draft.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid answer draft.' }, { status: 400 });
  if (!getDatabase().sqlite.prepare('SELECT 1 FROM applications WHERE id = ?').get(params.id)) return json({ error: 'Application not found.' }, { status: 404 });
  try {
    saveApplicationAnswerDraft(params.id, parsed.data.questionKey, parsed.data.answer, parsed.data.reviewed);
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Answer draft could not be saved.' }, { status: 423 });
  }
};
