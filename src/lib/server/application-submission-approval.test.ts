import { describe, expect, it } from 'vitest';
import {
  APPLICATION_SUBMISSION_APPROVAL_TTL_MS,
  consumeApplicationSubmissionApproval,
  issueApplicationSubmissionApproval
} from './application-submission-approval.js';

const binding = {
  applicationId: 'application-1',
  sessionId: 'session-1',
  itemId: 'item-1',
  reviewHash: 'a'.repeat(64)
};

describe('application submission approval tokens', () => {
  it('expires after ten minutes', () => {
    const issued = issueApplicationSubmissionApproval(binding, 1_000);
    expect(issued.expiresAt).toBe(new Date(1_000 + APPLICATION_SUBMISSION_APPROVAL_TTL_MS).toISOString());
    expect(consumeApplicationSubmissionApproval(issued.token, binding, 1_000 + APPLICATION_SUBMISSION_APPROVAL_TTL_MS)).toBe(false);
  });

  it('is single-use', () => {
    const issued = issueApplicationSubmissionApproval(binding, 2_000);
    expect(consumeApplicationSubmissionApproval(issued.token, binding, 2_001)).toBe(true);
    expect(consumeApplicationSubmissionApproval(issued.token, binding, 2_002)).toBe(false);
  });

  it('is bound to the application, session, queue item, and review hash', () => {
    const issued = issueApplicationSubmissionApproval(binding, 3_000);
    expect(consumeApplicationSubmissionApproval(issued.token, { ...binding, applicationId: 'other' }, 3_001)).toBe(false);
    const second = issueApplicationSubmissionApproval(binding, 3_000);
    expect(consumeApplicationSubmissionApproval(second.token, { ...binding, reviewHash: 'b'.repeat(64) }, 3_001)).toBe(false);
  });
});
