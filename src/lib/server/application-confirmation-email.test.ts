import { describe, expect, it } from 'vitest';
import { matchApplicationConfirmationEmail } from './application-confirmation-email.js';

const base = {
  subject: 'We received your application',
  text: 'Thank you for applying to Northstar Labs for the Senior Software Engineer position. Your application has been received.',
  html: '<p>Thank you for applying to <strong>Northstar Labs</strong> for the <strong>Senior Software Engineer</strong> position.</p>',
  employerName: 'Northstar Labs',
  jobTitle: 'Senior Software Engineer',
  startedAt: '2026-11-21T15:00:00.000Z',
  messageDate: '2026-11-21T15:04:00.000Z'
};

describe('application confirmation email matching', () => {
  it('requires a confirmation phrase, employer, role, and post-submission timestamp', () => {
    expect(matchApplicationConfirmationEmail(base)?.matchedSignals).toEqual([
      'explicit_application_confirmation_phrase',
      'employer_name_match',
      'job_title_match',
      'message_received_after_submission'
    ]);
  });

  it('does not match generic job alerts or interview invitations', () => {
    expect(matchApplicationConfirmationEmail({
      ...base,
      subject: 'New jobs you may like',
      text: 'Northstar Labs has an opening for a Senior Software Engineer.'
    })).toBeNull();
    expect(matchApplicationConfirmationEmail({
      ...base,
      subject: 'Interview invitation',
      text: 'Northstar Labs would like to interview you for the Senior Software Engineer role.'
    })).toBeNull();
  });

  it('requires both employer and role evidence to reduce cross-application matches', () => {
    expect(matchApplicationConfirmationEmail({
      ...base,
      text: 'Thank you for applying. We received your application for a Senior Software Engineer role.'
    })).toBeNull();
    expect(matchApplicationConfirmationEmail({
      ...base,
      text: 'Thank you for applying to Northstar Labs for a Product Designer role.'
    })).toBeNull();
  });

  it('rejects old messages, messages before submission, and unreasonable future dates', () => {
    expect(matchApplicationConfirmationEmail({
      ...base,
      messageDate: '2026-11-20T12:00:00.000Z'
    })).toBeNull();
    expect(matchApplicationConfirmationEmail({
      ...base,
      messageDate: '2026-11-21T14:50:00.000Z'
    })).toBeNull();
    expect(matchApplicationConfirmationEmail({
      ...base,
      messageDate: '2026-12-20T12:00:00.000Z'
    })).toBeNull();
  });

  it('accepts a single-token employer or job title only when that token appears in the message', () => {
    expect(matchApplicationConfirmationEmail({
      ...base,
      employerName: 'OpenAI',
      jobTitle: 'Researcher',
      text: 'Thank you for applying to OpenAI for Researcher. We received your application.'
    })).not.toBeNull();
  });
});
