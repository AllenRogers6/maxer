import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  beginApplicationSubmission,
  getApplicationSessionItem,
  recordApplicationSubmission,
  requireApplicationCapability,
  updateApplicationSessionItem
} from '#lib/server/application-automation.js';
import {
  BrowserAssistanceError,
  getApplicationBrowserAssistanceSession,
  submitApplicationThroughActiveBrowser
} from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ confirmed: z.literal(true) }).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Explicit submission confirmation is required.' }, { status: 400 }); }
  if (!schema.safeParse(body).success) return json({ error: 'Explicit submission confirmation is required.' }, { status: 400 });
  const item = getApplicationSessionItem(params.itemId);
  if (!item || item.sessionId !== params.id) return json({ error: 'Queue item not found.' }, { status: 404 });
  if (item.mode !== 'automatic' || item.status !== 'awaiting_approval' ||
      item.sessionStatus !== 'running' || !item.automaticConsentAt) {
    return json({ error: 'Only an actively authorized, reviewed automatic-mode queue item can be submitted.' }, { status: 409 });
  }
  let submissionStarted = false;
  try {
    const adapter = requireApplicationCapability(item.applicationId, 'submit');
    const session = getApplicationBrowserAssistanceSession(item.applicationId);
    if (!session || !item.accountId || session.accountId !== item.accountId || session.host !== adapter.host) {
      return json({ error: 'Open the matching employer account browser profile in Applications before submitting.' }, { status: 409 });
    }
    const claimed = beginApplicationSubmission(params.itemId);
    if (!claimed) return json({ error: 'The submission queue item is no longer available.' }, { status: 409 });
    submissionStarted = true;
    const result = await submitApplicationThroughActiveBrowser(item.applicationId, adapter.host);
    if (!result.confirmationDetected) {
      updateApplicationSessionItem(params.itemId, 'needs_user', 'Submit was activated, but the employer confirmation could not be verified. Check the employer page before retrying.');
      return json({ clicked: true, confirmed: false, message: 'The submit control was activated, but no success confirmation was detected. Verify the employer page manually; Maxer will not retry.' });
    }
    recordApplicationSubmission(params.itemId, 'Employer confirmation detected.');
    return json({ submitted: true, confirmed: true });
  } catch (error) {
    if (submissionStarted) {
      try {
        updateApplicationSessionItem(
          params.itemId,
          'needs_user',
          'A submission attempt was interrupted or could not be verified. Inspect the employer page manually; Maxer will not retry.'
        );
      } catch { /* The item may already have been finalized by a successful confirmation. */ }
    }
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: error instanceof Error ? error.message : 'Submission was blocked.' }, { status: 409 });
  }
};
