import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getSourceAccessDefaults, saveSourceAccessDefaults } from '#lib/server/source-access.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  defaults: z.object({
    'jobs.discover': z.boolean(),
    'jobs.fetch_details': z.boolean(),
    'jobs.store': z.boolean(),
    'jobs.display': z.boolean(),
    'applications.open': z.boolean(),
    'applications.browser_assist': z.boolean(),
    'applications.autofill': z.boolean(),
    'applications.attach_documents': z.boolean(),
    'applications.screening_assist': z.boolean(),
    'applications.submit': z.boolean()
  }).strict()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ defaults: getSourceAccessDefaults() });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Every source permission default must be a boolean.' }, { status: 400 });
  try {
    return json({ ok: true, defaults: saveSourceAccessDefaults(parsed.data.defaults) });
  } catch {
    return json({ error: 'Source permission defaults could not be saved.' }, { status: 500 });
  }
};
