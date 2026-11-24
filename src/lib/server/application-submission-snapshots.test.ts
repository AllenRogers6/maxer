import { describe, expect, it } from 'vitest';
import { createApplicationSubmissionConfirmationSnapshot } from './application-submission-snapshots.js';

describe('application submission confirmation snapshots', () => {
  it('strips URL queries and fragments and preserves no user-entered values', () => {
    const snapshot = JSON.parse(createApplicationSubmissionConfirmationSnapshot({
      state: 'employer_confirmation_detected',
      result: 'Employer confirmation detected.',
      pageUrl: 'https://jobs.example.test/confirmation?candidate=private#token',
      pageTitle: 'Application confirmation',
      evidenceExcerpt: 'Your application has been received.',
      httpStatus: 200,
      recordedAt: '2026-11-21T12:00:00.000Z'
    }));
    expect(snapshot).toMatchObject({
      version: 2,
      state: 'employer_confirmation_detected',
      pageUrl: 'https://jobs.example.test/confirmation',
      pageTitle: 'Application confirmation',
      evidenceExcerpt: 'Your application has been received.',
      httpStatus: 200
    });
    expect(JSON.stringify(snapshot)).not.toContain('candidate=private');
    expect(JSON.stringify(snapshot)).not.toContain('token');
  });

  it('distinguishes user-verified manual submission from user-verified non-submission', () => {
    const submitted = JSON.parse(createApplicationSubmissionConfirmationSnapshot({
      state: 'manual_submission_verified',
      result: 'User verified submission.',
      recordedAt: '2026-11-21T12:00:00.000Z'
    }));
    const notSubmitted = JSON.parse(createApplicationSubmissionConfirmationSnapshot({
      state: 'manual_not_submitted_verified',
      result: 'User verified not submitted.',
      recordedAt: '2026-11-21T12:01:00.000Z'
    }));
    expect(submitted.state).toBe('manual_submission_verified');
    expect(notSubmitted.state).toBe('manual_not_submitted_verified');
    expect(submitted.pageUrl).toBe('');
    expect(notSubmitted.pageUrl).toBe('');
  });
});

