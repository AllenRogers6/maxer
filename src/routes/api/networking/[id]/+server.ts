import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  deleteNetworkingContact, getNetworkingContact, NetworkingError,
  updateNetworkingContact
} from '#lib/server/networking.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  fullName: z.string().trim().min(1).max(120),
  company: z.string().max(160).optional(),
  role: z.string().max(160).optional(),
  email: z.string().trim().max(320).nullable().optional(),
  phone: z.string().max(80).nullable().optional(),
  linkedinUrl: z.string().max(2048).nullable().optional(),
  relationshipType: z.enum(['recruiter', 'hiring_manager', 'colleague', 'mentor', 'peer', 'referral', 'other']),
  status: z.enum(['prospect', 'contacted', 'connected', 'inactive']),
  source: z.string().max(160).optional(),
  notes: z.string().max(4000).optional(),
  nextFollowUpAt: z.string().max(64).nullable().optional()
}).strict();

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'A complete valid contact record is required.' }, { status: 400 });
  try {
    const contact = updateNetworkingContact(locals.ownerId, params.id, parsed.data);
    if (!contact) return json({ error: 'Contact was not found.' }, { status: 404 });
    return json({ ok: true, contact });
  } catch (error) {
    if (error instanceof NetworkingError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Unable to update this contact.' }, { status: 500 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return deleteNetworkingContact(locals.ownerId, params.id)
    ? json({ ok: true })
    : json({ error: 'Contact was not found.' }, { status: 404 });
};
