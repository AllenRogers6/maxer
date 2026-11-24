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
  recordedAt: string;
}): string {
  let pageUrl = '';
  try {
    if (input.pageUrl) {
      const url = new URL(input.pageUrl);
      pageUrl = url.origin + url.pathname;
    }
  } catch {
    pageUrl = '';
  }
  return JSON.stringify({
    version: 1,
    state: input.state,
    result: input.result.replace(/[\r\n\0]/g, ' ').slice(0, 120),
    pageUrl,
    recordedAt: input.recordedAt
  });
}

