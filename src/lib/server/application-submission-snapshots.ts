export type ApplicationSubmissionConfirmationState =
  | 'employer_confirmation_detected'
  | 'outcome_uncertain'
  | 'blocked_before_transmission'
  | 'manual_submission_verified'
  | 'manual_not_submitted_verified';

export function createApplicationSubmissionConfirmationSnapshot(input: {
  state: ApplicationSubmissionConfirmationState;
  result: string;
  pageUrl?: string | null;
  pageTitle?: string | null;
  evidenceExcerpt?: string | null;
  httpStatus?: number | null;
  recordedAt: string;
}): string {
  let pageUrl = '';
  try {
    if (input.pageUrl) {
      const url = new URL(input.pageUrl);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        pageUrl = url.origin + url.pathname;
      }
    }
  } catch {
    pageUrl = '';
  }
  return JSON.stringify({
    version: 2,
    state: input.state,
    result: input.result.replace(/[\r\n\0]/g, ' ').slice(0, 120),
    pageUrl,
    pageTitle: (input.pageTitle ?? '').replace(/[\r\n\0]/g, ' ').slice(0, 160),
    evidenceExcerpt: (input.evidenceExcerpt ?? '').replace(/[\r\n\0]/g, ' ').slice(0, 240),
    httpStatus: Number.isInteger(input.httpStatus) && input.httpStatus! >= 100 && input.httpStatus! <= 599 ? input.httpStatus : null,
    recordedAt: input.recordedAt
  });
}
