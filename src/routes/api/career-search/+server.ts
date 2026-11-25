import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { findCareersFromDescription } from '#lib/server/career-discovery.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  description: z.string().trim().min(20).max(1200)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > 8192) return json({ error: 'Description is too large.' }, { status: 413 });
  let raw: string;
  try { raw = await request.text(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  if (raw.length > 8192) return json({ error: 'Description is too large.' }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw) as unknown; } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Describe the kind of work you want in at least 20 characters.' }, { status: 400 });
  try {
    const matches = findCareersFromDescription(parsed.data.description);
    return json({ matches, method: 'local-keyword-and-task-matching' }, { headers: { 'cache-control': 'no-store' } });
  } catch {
    return json({ error: 'Career descriptions could not be matched. Confirm O*NET data has finished syncing.' }, { status: 503 });
  }
};
