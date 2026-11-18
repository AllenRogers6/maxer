import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  getUserPluginStorage,
  removeUserPluginStorage,
  setUserPluginStorage
} from '#lib/server/plugins.js';
import type { RequestHandler } from './$types.js';

const keySchema = z.string().regex(/^[A-Za-z0-9._-]{1,80}$/);
const inputSchema = z.object({
  key: keySchema,
  value: z.unknown()
}).strict().refine((value) => Object.prototype.hasOwnProperty.call(value, 'value'));

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : 'Plugin storage operation failed.';
  const status = /was not found/i.test(message) ? 404 : /permission/i.test(message) ? 403 : /enable the plugin/i.test(message) ? 409 : 400;
  return json({ error: message }, { status });
}

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const key = keySchema.safeParse(url.searchParams.get('key'));
  if (!key.success) return json({ error: 'A valid storage key is required.' }, { status: 400 });
  try {
    return json({ value: getUserPluginStorage(params.id, key.data) });
  } catch (error) {
    return failure(error);
  }
};

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'A valid storage key and JSON value are required.' }, { status: 400 });
  try {
    setUserPluginStorage(params.id, parsed.data.key, parsed.data.value);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
};

export const DELETE: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = z.object({ key: keySchema }).strict().safeParse(body);
  if (!parsed.success) return json({ error: 'A valid storage key is required.' }, { status: 400 });
  try {
    return json({ ok: true, removed: removeUserPluginStorage(params.id, parsed.data.key) });
  } catch (error) {
    return failure(error);
  }
};
