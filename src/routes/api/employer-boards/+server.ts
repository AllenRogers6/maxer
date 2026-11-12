import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listEmployerBoardDirectory, setEmployerBoardEnabled } from '#lib/server/employer-boards.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ boards: listEmployerBoardDirectory() });
};

