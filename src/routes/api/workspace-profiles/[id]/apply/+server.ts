import { json } from '@sveltejs/kit';
import { applyWorkspacePersonalizationProfile, WorkspacePersonalizationError } from '#lib/server/workspace-personalization.js';
import { getSearchPreferences } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const profile = applyWorkspacePersonalizationProfile(params.id);
    return json({ ok: true, profile, preferences: getSearchPreferences() }, {
      headers: { 'cache-control': 'no-store' }
    });
  } catch (error) {
    const status = error instanceof WorkspacePersonalizationError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'The profile could not be applied.' }, { status });
  }
};
