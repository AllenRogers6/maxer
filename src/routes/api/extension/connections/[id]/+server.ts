import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { revokeBrowserExtensionConnection } from '#lib/server/browser-extension-connections.js';
import type { RequestHandler } from './$types.js';

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!z.string().uuid().safeParse(params.id).success) return json({ error: 'Invalid connection ID.' }, { status: 400 });
  if (!revokeBrowserExtensionConnection(locals.ownerId, params.id)) {
    return json({ error: 'The active extension connection was not found.' }, { status: 404 });
  }
  return json({ ok: true });
};
