import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { autofillConfirmedProfile, BrowserAssistanceError } from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  repairFields: z.array(z.enum(['fullName', 'firstName', 'middleName', 'middleInitial', 'lastName', 'nameSuffix', 'email', 'phone', 'phoneCountry', 'location', 'city', 'cityState', 'state', 'postalCode', 'country', 'applicationSource'])).max(15).optional()
}).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid profile autofill request.' }, { status: 400 });
  }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid profile repair fields.' }, { status: 400 });
  try {
    const result = await autofillConfirmedProfile(params.id, parsed.data.repairFields ?? []);
    return json(result);
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Confirmed profile autofill could not be completed.' }, { status: 503 });
  }
};
