import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { auditCredentialProviderHandoff, getLinkedExternalCredential } from '#lib/server/credential-providers.js';
import { handoffExternalCredentialToActiveBrowser, BrowserAssistanceError } from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ accountId: z.string().min(1).max(64), confirmed: z.literal(true) }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Explicit credential handoff confirmation is required.' }, { status: 400 });
  try {
    const { link, credential } = await getLinkedExternalCredential(parsed.data.accountId);
    const result = await handoffExternalCredentialToActiveBrowser(new URL(link.itemUrl).hostname, credential);
    auditCredentialProviderHandoff(parsed.data.accountId);
    return json({ ok: true, provider: link.provider, itemTitle: link.itemTitle, ...result });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: error instanceof Error ? error.message : 'Credential handoff failed.' }, { status: 409 });
  }
};
