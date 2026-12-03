import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  createWorkspacePersonalizationProfile,
  listWorkspacePersonalizationProfiles,
  WorkspacePersonalizationError
} from '#lib/server/workspace-personalization.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(300).optional()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ profiles: listWorkspacePersonalizationProfiles() }, {
    headers: { 'cache-control': 'private, no-store' }
  });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return json({ error: 'Invalid profile details.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a profile name and a description of 300 characters or fewer.' }, { status: 400 });
  try {
    const profile = createWorkspacePersonalizationProfile(parsed.data);
    return json({ profile }, { status: 201, headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const status = error instanceof WorkspacePersonalizationError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'The profile could not be saved.' }, { status });
  }
};
