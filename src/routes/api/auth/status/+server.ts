import { json } from '@sveltejs/kit';
import { ownerExists } from '#lib/server/auth.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => json({
  initialized: ownerExists(),
  authenticated: locals.ownerId !== null
});
