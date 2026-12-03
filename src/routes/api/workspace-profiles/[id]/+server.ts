import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  deleteWorkspacePersonalizationProfile,
  updateWorkspacePersonalizationProfile,
  updateWorkspacePersonalizationProfileDetails,
  WorkspacePersonalizationError
} from '#lib/server/workspace-personalization.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(300).optional()
}).strict();

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return json({ error: 'Invalid profile details.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a profile name and a description of 300 characters or fewer.' }, { status: 400 });
  try {
    const profile = updateWorkspacePersonalizationProfile(params.id, parsed.data);
    if (!profile) return json({ error: 'Personalization profile was not found.' }, { status: 404 });
    return json({ profile }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const status = error instanceof WorkspacePersonalizationError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'The profile could not be updated.' }, { status });
  }
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return json({ error: 'Invalid profile details.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a profile name and a description of 300 characters or fewer.' }, { status: 400 });
  try {
    const profile = updateWorkspacePersonalizationProfileDetails(params.id, parsed.data);
    if (!profile) return json({ error: 'Personalization profile was not found.' }, { status: 404 });
    return json({ profile }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const status = error instanceof WorkspacePersonalizationError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'The profile details could not be saved.' }, { status });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    if (!deleteWorkspacePersonalizationProfile(params.id)) {
      return json({ error: 'Personalization profile was not found.' }, { status: 404 });
    }
    return json({ ok: true });
  } catch {
    return json({ error: 'The profile could not be deleted.' }, { status: 500 });
  }
};
