import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { getPossibleRequirementEvidence } from '#lib/server/recommendation-embeddings.js';
import { getDatabase } from '#lib/server/db/index.js';

const schema = z.object({
  unknownRequirements: z.array(z.string().trim().min(4).max(500)).max(40)
}).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const exists = getDatabase().sqlite.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(params.id);
  if (!exists) return json({ error: 'Job was not found.' }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Provide unresolved job requirements.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose up to 40 unresolved requirements.' }, { status: 400 });
  try {
    return json(await getPossibleRequirementEvidence(params.id, parsed.data.unknownRequirements));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Evidence suggestions could not be generated.' }, { status: 503 });
  }
};
