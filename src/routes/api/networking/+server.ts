import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createNetworkingContact, listNetworkingContacts, NetworkingError } from '#lib/server/networking.js';
import type { RequestHandler } from './$types.js';

const contactSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  company: z.string().max(160).optional(),
  role: z.string().max(160).optional(),
  email: z.string().trim().max(320).nullable().optional(),
  phone: z.string().max(80).nullable().optional(),
  linkedinUrl: z.string().max(2048).nullable().optional(),
  relationshipType: z.enum(['recruiter', 'hiring_manager', 'colleague', 'mentor', 'peer', 'referral', 'other']),
  status: z.enum(['prospect', 'contacted', 'connected', 'inactive']).optional(),
  source: z.string().max(160).optional(),
  notes: z.string().max(4000).optional(),
  nextFollowUpAt: z.string().max(64).nullable().optional()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ contacts: listNetworkingContacts(locals.ownerId) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid contact name, relationship type, and optional contact details.' }, { status: 400 });
  try {
    return json({ ok: true, contact: createNetworkingContact(locals.ownerId, parsed.data) }, { status: 201 });
  } catch (error) {
    if (error instanceof NetworkingError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Unable to save this contact.' }, { status: 500 });
  }
};
