import { randomBytes } from 'node:crypto';

export const APPLICATION_SUBMISSION_APPROVAL_TTL_MS = 10 * 60 * 1000;

export interface ApplicationSubmissionApprovalBinding {
  applicationId: string;
  sessionId: string;
  itemId: string;
  reviewHash: string;
}

interface StoredApproval extends ApplicationSubmissionApprovalBinding {
  expiresAt: number;
}

const approvals = new Map<string, StoredApproval>();
const MAX_PENDING_APPROVALS = 2000;

function pruneExpiredApprovals(now: number): void {
  for (const [token, approval] of approvals) {
    if (approval.expiresAt <= now) approvals.delete(token);
  }
  while (approvals.size >= MAX_PENDING_APPROVALS) {
    const oldest = approvals.keys().next().value;
    if (oldest === undefined) break;
    approvals.delete(oldest);
  }
}

export function issueApplicationSubmissionApproval(
  binding: ApplicationSubmissionApprovalBinding,
  now = Date.now()
): { token: string; expiresAt: string } {
  pruneExpiredApprovals(now);
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + APPLICATION_SUBMISSION_APPROVAL_TTL_MS;
  approvals.set(token, { ...binding, expiresAt });
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

export function consumeApplicationSubmissionApproval(
  token: string,
  binding: ApplicationSubmissionApprovalBinding,
  now = Date.now()
): boolean {
  const approval = approvals.get(token);
  approvals.delete(token);
  return Boolean(approval &&
    approval.expiresAt > now &&
    approval.applicationId === binding.applicationId &&
    approval.sessionId === binding.sessionId &&
    approval.itemId === binding.itemId &&
    approval.reviewHash === binding.reviewHash);
}
