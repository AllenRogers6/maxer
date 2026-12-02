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
  const httpStatus = input.httpStatus;
  const safeHttpStatus = typeof httpStatus === 'number' && Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599
    ? httpStatus
    : null;
  return JSON.stringify({
    version: 2,
    state: input.state,
    result: input.result.replace(/[\r\n\0]/g, ' ').slice(0, 120),
    pageUrl,
    pageTitle: (input.pageTitle ?? '').replace(/[\r\n\0]/g, ' ').slice(0, 160),
    evidenceExcerpt: (input.evidenceExcerpt ?? '').replace(/[\r\n\0]/g, ' ').slice(0, 240),
    httpStatus: safeHttpStatus,
    recordedAt: input.recordedAt
  });
}


export function createResolvedApplicationSubmissionConfirmationSnapshot(input: {
  state: 'manual_submission_verified' | 'manual_not_submitted_verified';
  result: string;
  previousSnapshotJson?: string | null;
  recordedAt: string;
}): string {
  let previous: Record<string, unknown> = {};
  if (input.previousSnapshotJson && input.previousSnapshotJson.length <= 16_384) {
    try {
      const value: unknown = JSON.parse(input.previousSnapshotJson);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const candidate = value as Record<string, unknown>;
        if (candidate.version === 2 && candidate.state === 'outcome_uncertain') previous = candidate;
      }
    } catch { /* Ignore invalid or older snapshots. */ }
  }
  return createApplicationSubmissionConfirmationSnapshot({
    state: input.state,
    result: input.result,
    pageUrl: typeof previous.pageUrl === 'string' ? previous.pageUrl : null,
    pageTitle: typeof previous.pageTitle === 'string' ? previous.pageTitle : null,
    evidenceExcerpt: typeof previous.evidenceExcerpt === 'string' ? previous.evidenceExcerpt : null,
    httpStatus: typeof previous.httpStatus === 'number' ? previous.httpStatus : null,
    recordedAt: input.recordedAt
  });
}
