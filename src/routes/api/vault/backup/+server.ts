import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { exportVaultBackup, getVaultStatus, restoreVaultBackup } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

const schema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('export'), recoveryKey: z.string().min(1).max(128) }).strict(),
  z.object({ mode: z.literal('restore'), recoveryKey: z.string().min(1).max(128), backup: z.unknown() }).strict()
]);

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'A valid encrypted vault backup request is required.' }, { status: 400 });
  try {
    if (parsed.data.mode === 'export') return json({ ok: true, backup: await exportVaultBackup(parsed.data.recoveryKey) });
    restoreVaultBackup(parsed.data.backup, parsed.data.recoveryKey);
    return json({ ok: true, status: getVaultStatus() }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Vault backup operation failed.' }, { status: 400 });
  }
};
