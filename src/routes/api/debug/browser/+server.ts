import { json } from '@sveltejs/kit';
import { clearBrowserDebugEntries, listBrowserDebugEntries } from '#lib/server/browser-debug.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const after = Math.max(0, Number(url.searchParams.get('after') ?? 0) || 0);
  return json({ entries: listBrowserDebugEntries(after) }, { headers: { 'cache-control': 'no-store' } });
};

export const DELETE: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  clearBrowserDebugEntries();
  return json({ ok: true });
};
