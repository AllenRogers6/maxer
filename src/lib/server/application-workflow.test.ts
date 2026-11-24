import { describe, expect, it } from 'vitest';
import { classifyApplicationReply, safeApplicationEmailUrl } from './application-workflow.js';

describe('local application reply classification', () => {
  it('classifies interview, rejection, and request replies without changing application state', () => {
    expect(classifyApplicationReply('Interview invitation', 'We would like to schedule an interview next week.'))
      .toMatchObject({ classification: 'interview', proposedStatus: 'interview_requested' });
    expect(classifyApplicationReply('Application update', 'We decided to pursue other candidates.'))
      .toMatchObject({ classification: 'rejection', proposedStatus: 'rejected' });
    expect(classifyApplicationReply('Next steps', 'Please complete the assessment before Friday.'))
      .toMatchObject({ classification: 'request', proposedStatus: 'assessment' });
  });

  it('rejects ambiguous or unrecognized messages', () => {
    expect(classifyApplicationReply('Interview update', 'We are not moving forward after the interview.')).toBeNull();
    expect(classifyApplicationReply('Thanks', 'We received your message and will be in touch.')).toBeNull();
  });
});

describe('application email evidence links', () => {
  it('keeps HTTPS employer-domain paths while stripping query and fragment tokens', () => {
    expect(safeApplicationEmailUrl(
      'Continue: https://boards.example.com/candidate/application/42?token=private#details',
      'example.com'
    )).toBe('https://boards.example.com/candidate/application/42');
  });

  it('rejects unrelated domains, credentials, custom ports, and insecure URLs', () => {
    expect(safeApplicationEmailUrl('https://evil.example/candidate/application', 'example.com')).toBeNull();
    expect(safeApplicationEmailUrl('https://user:pass@example.com/application', 'example.com')).toBeNull();
    expect(safeApplicationEmailUrl('https://example.com:8443/application', 'example.com')).toBeNull();
    expect(safeApplicationEmailUrl('http://example.com/application', 'example.com')).toBeNull();
  });
});
