import type { RequestHandler } from './$types.js';
import { exportWorkspaceData } from '#lib/server/data-management.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return new Response(JSON.stringify({ error: 'Authentication required.' }), {
    status: 401,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  });

  const filename = 'maxer-export-' + new Date().toISOString().slice(0, 10) + '.json';
  return new Response(JSON.stringify(exportWorkspaceData(), null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': 'attachment; filename="' + filename + '"',
      'cache-control': 'no-store'
    }
  });
};
