import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addSource, listSources } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const base = {
  displayName: z.string().trim().min(1).max(100)
};
const inputSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('lever'), identifier: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i) }).strict(),
  z.object({ ...base, kind: z.enum(['greenhouse', 'breezy', 'recruitee', 'teamtailor', 'smartrecruiters']), identifier: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/i) }).strict(),
  z.object({ ...base, kind: z.literal('ashby'), identifier: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i) }).strict(),
  z.object({ ...base, kind: z.literal('workday'), identifier: z.string().trim().min(1).max(2048).regex(/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/[a-z0-9_-]+$/i) }).strict(),
  z.object({ ...base, kind: z.literal('oracle_hcm'), identifier: z.string().trim().min(1).max(2048).regex(/^[a-z0-9-]+\.fa\.[a-z0-9-]+\.oraclecloud\.com\/CX(?:_\d+)?$/i) }).strict(),
  z.object({ ...base, kind: z.literal('public_page'), identifier: z.string().trim().url().max(2048) }).strict()
]);

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ sources: listSources() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid source type, display name, and board identifier.' }, { status: 400 });
  try {
    const created = addSource(parsed.data);
    return json({ ok: true, ...created }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to save this source.' }, { status: 409 });
  }
};
