import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { automaticUpdatesAvailability, getDesktopSettings, updateDesktopSettings } from '#lib/server/desktop-settings.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ autoUpdatesEnabled: z.boolean() }).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ settings: getDesktopSettings(), availability: automaticUpdatesAvailability() });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid desktop settings.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose whether automatic updates are enabled.' }, { status: 400 });
  const availability = automaticUpdatesAvailability();
  if (parsed.data.autoUpdatesEnabled && !availability.supported) {
    return json({ error: availability.reason, availability }, { status: 409 });
  }
  try {
    const settings = updateDesktopSettings(parsed.data);
    return json({ ok: true, settings, availability });
  } catch {
    return json({ error: 'Desktop settings could not be saved.' }, { status: 500 });
  }
};
