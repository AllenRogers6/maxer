import { json } from '@sveltejs/kit';
import { syncConfiguredJobAlertMailboxes } from '#lib/server/job-alert-mailbox.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const result = await syncConfiguredJobAlertMailboxes(20);
    return json({ ok: true, ...result });
  } catch {
    return json({ error: 'Mailbox synchronization failed. Check the connection settings and worker diagnostics.' }, { status: 502 });
  }
};
