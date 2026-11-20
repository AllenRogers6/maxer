import { json } from '@sveltejs/kit';
import { authenticateBrowserExtension } from '#lib/server/browser-extension-connections.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ request }) => {
  const connection = authenticateBrowserExtension(request);
  if (!connection) return json({ error: 'Invalid or revoked Maxer extension connection.' }, { status: 401 });
  return json({
    ok: true,
    connection: { name: connection.name, permissions: connection.permissions },
    actions: {
      readJobs: connection.permissions.includes('jobs:read'),
      saveJobs: connection.permissions.includes('jobs:write'),
      autofill: connection.permissions.includes('profile:read'),
      tailor: connection.permissions.includes('tailoring:write'),
      markApplied: connection.permissions.includes('applications:write')
    }
  });
};
