import { json } from '@sveltejs/kit';
import { readBoundedRequestText } from '#lib/server/external-import-auth.js';
import { employerDiscoveryImportSchema, importEmployerDiscoveries } from '#lib/server/employer-discovery.js';
import type { RequestHandler } from './$types.js';

const schema = employerDiscoveryImportSchema;

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(await readBoundedRequestText(request, 2 * 1024 * 1024)); } catch (error) { return json({ error: error instanceof Error ? error.message : 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'WDC discovery payload is invalid.' }, { status: 400 });
  const imported = importEmployerDiscoveries(parsed.data);
  return json({ ok: true, imported });
};
