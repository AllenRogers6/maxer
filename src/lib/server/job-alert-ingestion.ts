// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { addManualJob } from './jobs.js';
import { importJobPostingFromUrl } from './public-pages.js';
import { extractJobAlertUrls, isAllowedEmailSender, normalizeEmailSender } from './job-alert-import.js';

export class JobAlertSenderDeniedError extends Error {
  constructor() {
    super('This sender is not on the configured job-alert allowlist.');
    this.name = 'JobAlertSenderDeniedError';
  }
}

export interface JobAlertImportResult {
  sender: string;
  imported: number;
  urlCount: number;
  results: Array<{ url: string; imported: boolean; id?: string; error?: string }>;
}

export async function importJobAlertPayload(payload: Record<string, unknown>): Promise<JobAlertImportResult> {
  const sender = normalizeEmailSender(payload.From ?? payload.from ?? payload.sender);
  const allowlist = process.env.MAXER_EMAIL_IMPORT_ALLOWED_SENDERS ?? '';
  if (!sender || !isAllowedEmailSender(sender, allowlist)) throw new JobAlertSenderDeniedError();

  const urls = extractJobAlertUrls(payload.TextBody, payload.HtmlBody, payload.text, payload.html, payload.body);
  const results: JobAlertImportResult['results'] = [];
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
  return { sender, urlCount: urls.length, imported: results.filter((item) => item.imported).length, results };
}
