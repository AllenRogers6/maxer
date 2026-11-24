import { describe, expect, it } from 'vitest';
import { assessJobQuality } from './recommendation-platform.js';

const base = {
  id: 'job-1',
  title: 'Software Engineer',
  employerName: 'Example Systems',
  descriptionText: 'Build and maintain reliable software services with a collaborative engineering team.',
  locationText: 'Minneapolis, MN',
  payMinCents: 7000000,
  payMaxCents: 9500000,
  currency: 'USD',
  postedAt: new Date().toISOString(),
  firstSeenAt: new Date().toISOString(),
  lastSeenAt: new Date().toISOString(),
  lastVerifiedAt: new Date().toISOString(),
  status: 'active',
  sourceUrl: 'https://careers.examplesystems.com/jobs/123',
  applyUrl: 'https://careers.examplesystems.com/apply/123'
};

describe('local job-safety signals', () => {
  it('reports concrete scam indicators with explanations without declaring a verdict', () => {
    const result = assessJobQuality({
      ...base,
      descriptionText: 'Applicants must pay a training fee before starting. Contact recruiter at hiring@gmail.com.',
      applyUrl: 'https://example-apply-now.invalid/form'
    });
    expect(result.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'candidate_fee', severity: 'critical' }),
      expect.objectContaining({ code: 'consumer_email_contact', severity: 'warning' }),
      expect.objectContaining({ code: 'source_apply_domain_mismatch', severity: 'warning' })
    ]));
    expect(result.riskLevel).toBe('critical');
    expect(result).not.toHaveProperty('isScam');
    expect(result).not.toHaveProperty('verdict');
  });

  it('does not label an ordinary listing as suspicious solely because it has no pay range', () => {
    const result = assessJobQuality({ ...base, payMinCents: null, payMaxCents: null });
    expect(result.signals.some((signal) => signal.severity === 'critical' || signal.severity === 'high')).toBe(false);
    expect(result.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'missing_pay', severity: 'info' })
    ]));
  });

  it('flags premature requests for sensitive banking or identity data', () => {
    const result = assessJobQuality({
      ...base,
      descriptionText: 'Before an interview, send your Social Security number and bank account details to the recruiter.'
    });
    expect(result.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'premature_sensitive_data', severity: 'high' })
    ]));
  });
});
