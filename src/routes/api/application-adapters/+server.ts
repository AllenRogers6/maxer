import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listApplicationAdapters, saveApplicationAdapter } from '#lib/server/application-automation.js';
import { ApplicationAdapterInputSchema } from '#lib/application-adapter-config.js';
import type { RequestHandler } from './$types.js';

const inputSchema = ApplicationAdapterInputSchema;

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ adapters: listApplicationAdapters() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid permission record.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Review the adapter fields and permitted capabilities.' }, { status: 400 });
  const { mappingConfig, ...adapterInput } = parsed.data;
  try {
    const adapter = saveApplicationAdapter({
      ...adapterInput,
      evidenceUrl: parsed.data.evidenceUrl ?? null,
      permissionNotes: parsed.data.permissionNotes ?? null,
      ...(mappingConfig ? { mappingConfig } : {}),
      maxDailySubmissions: parsed.data.maxDailySubmissions ?? 3,
      maxConcurrency: parsed.data.maxConcurrency ?? 1
    });
    return json({ ok: true, adapter }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The adapter could not be saved.' }, { status: 409 });
  }
};
