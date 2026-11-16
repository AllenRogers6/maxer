import { json } from '@sveltejs/kit';
import { addManualJob } from '#lib/server/jobs.js';
import { importJobPostingFromUrl } from '#lib/server/public-pages.js';
import { hasValidBearerToken, readBoundedRequestText } from '#lib/server/external-import-auth.js';
import { extractJobAlertUrls, isAllowedEmailSender, normalizeEmailSender, parseRawEmailMessage } from '#lib/server/job-alert-import.js';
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
      payload = { From: parsed.sender, Subject: parsed.subject, TextBody: parsed.text, HtmlBody: parsed.html };
    } else {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid email payload.');
      payload = parsed as Record<string, unknown>;
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid email payload.' }, { status: 400 });
  }

  const sender = normalizeEmailSender(payload.From ?? payload.from ?? payload.sender);
  const allowlist = process.env.MAXER_EMAIL_IMPORT_ALLOWED_SENDERS ?? '';
  if (!sender || !isAllowedEmailSender(sender, allowlist)) {
    return json({ error: 'This sender is not on the configured job-alert allowlist.' }, { status: 403 });
  }
  const urls = extractJobAlertUrls(payload.TextBody, payload.HtmlBody, payload.text, payload.html, payload.body);
  if (!urls.length) return json({ ok: true, imported: 0, results: [] });

  const results: Array<{ url: string; imported: boolean; id?: string; error?: string }> = [];
  for (const url of urls) {
    try {
      const posting = await importJobPostingFromUrl(url, 'Job-alert employer');
      const saved = addManualJob({
        title: posting.title,
        employerName: posting.employerName,
        locationText: posting.locationText ?? '',
        url: posting.sourceUrl ?? url,
        descriptionText: posting.descriptionText ?? undefined
      });
      results.push({ url, imported: true, id: saved.id });
    } catch (error) {
      results.push({ url, imported: false, error: error instanceof Error ? error.message.slice(0, 300) : 'Unable to import posting.' });
    }
  }
  return json({ ok: true, sender, imported: results.filter((item) => item.imported).length, results }, { status: 201 });
};
