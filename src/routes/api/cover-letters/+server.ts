import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { listCoverLetters } from '#lib/server/cover-letters.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ coverLetters: listCoverLetters() }, { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return json({ error: 'Saved cover letters could not be read.' }, { status: 500 });
  }
};
