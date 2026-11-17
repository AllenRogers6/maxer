import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { purgeDocumentSourceSnapshots } from '#lib/server/document-retention.js';

const schema = z.object({ retentionDays: z.union([z.literal(30), z.literal(90), z.literal(365)]) }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a supported retention period.' }, { status: 400 });
  return json({ result: purgeDocumentSourceSnapshots(parsed.data.retentionDays) });
};
