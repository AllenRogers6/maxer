import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { importWorkspaceSyncBundle, WorkspaceSyncError } from '#lib/server/workspace-sync.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  passphrase: z.string().min(12).max(1024),
  bundle: z.unknown()
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return json({ error: 'Choose a valid encrypted sync file.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide the sync file and its passphrase.' }, { status: 400 });
  try {
    const result = await importWorkspaceSyncBundle(parsed.data.passphrase, parsed.data.bundle);
    return json({ ok: true, ...result }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const status = error instanceof WorkspaceSyncError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'The sync bundle could not be imported.' }, { status });
  }
};
