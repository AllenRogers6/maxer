import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createWorkspaceSyncBundle, WorkspaceSyncError } from '#lib/server/workspace-sync.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ passphrase: z.string().min(12).max(1024) }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return json({ error: 'Provide a sync passphrase.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Use a sync passphrase with at least 12 characters.' }, { status: 400 });
  try {
    const bundle = await createWorkspaceSyncBundle(parsed.data.passphrase);
    return json({ bundle }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const status = error instanceof WorkspaceSyncError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'The sync bundle could not be created.' }, { status });
  }
};
