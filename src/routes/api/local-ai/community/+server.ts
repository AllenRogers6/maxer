import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { startCommunityModelInstall } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  repository: z.string().min(3).max(200),
  revision: z.string().regex(/^[a-fA-F0-9]{7,64}$/),
  filename: z.string().min(5).max(240),
  sizeBytes: z.number().int().min(1024 * 1024).max(Number.MAX_SAFE_INTEGER),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
  license: z.string().min(1).max(80),
  licenseAccepted: z.literal(true)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid community model installation request.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Review the model metadata and accept its declared license before installation.' }, { status: 400 });
  try {
    const install = await startCommunityModelInstall(parsed.data);
    return json({ install }, { status: 202 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Community model installation could not start.' }, { status: 400 });
  }
};
