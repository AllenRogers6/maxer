import { json } from '@sveltejs/kit';
import { hasValidBearerToken, readBoundedRequestText } from '#lib/server/external-import-auth.js';
import { importJobAlertPayload, JobAlertSenderDeniedError } from '#lib/server/job-alert-ingestion.js';
import { parseRawEmailMessage } from '#lib/server/job-alert-import.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ request }) => {
  const token = process.env.MAXER_EMAIL_IMPORT_TOKEN;
  if (!token) return json({ error: 'Email job-alert imports are not configured.' }, { status: 503 });
  if (!hasValidBearerToken(request.headers.get('authorization'), token)) {
    return json({ error: 'Invalid import token.' }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    const raw = await readBoundedRequestText(request, 2 * 1024 * 1024);
    const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType.startsWith('message/rfc822') || contentType.startsWith('application/email')) {
      const parsed = parseRawEmailMessage(raw);
      payload = { From: parsed.sender, Subject: parsed.subject, TextBody: parsed.text, HtmlBody: parsed.html, MessageId: parsed.messageId };
    } else {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid email payload.');
      payload = parsed as Record<string, unknown>;
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid email payload.' }, { status: 400 });
  }

  try {
    const result = await importJobAlertPayload(payload);
    return json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    if (error instanceof JobAlertSenderDeniedError) return json({ error: error.message }, { status: 403 });
    return json({ error: error instanceof Error ? error.message : 'Unable to process job-alert email.' }, { status: 400 });
  }
};
