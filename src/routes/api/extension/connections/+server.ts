import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { BROWSER_EXTENSION_PERMISSIONS, createBrowserExtensionConnection, listBrowserExtensionConnections } from '#lib/server/browser-extension-connections.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  permissions: z.array(z.enum(BROWSER_EXTENSION_PERMISSIONS)).min(1).max(BROWSER_EXTENSION_PERMISSIONS.length)
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ connections: listBrowserExtensionConnections(locals.ownerId) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid connection details.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a connection name and at least one supported permission.' }, { status: 400 });
  try {
    const created = createBrowserExtensionConnection(locals.ownerId, parsed.data.name, parsed.data.permissions);
    return json(created, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The extension connection could not be created.' }, { status: 409 });
  }
};
