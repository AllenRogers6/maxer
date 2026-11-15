import { describe, expect, it } from 'vitest';
import { extractJobAlertUrls, isAllowedEmailSender, normalizeEmailSender } from './job-alert-import.js';

describe('authorized job alert parsing', () => {
  it('normalizes a sender from display-name email syntax', () => {
    expect(normalizeEmailSender('Job Alerts <alerts@example.com>')).toBe('alerts@example.com');
  });
  it('requires exact sender allowlist membership', () => {
    expect(isAllowedEmailSender('alerts@example.com', 'alerts@example.com, jobs@example.net')).toBe(true);
    expect(isAllowedEmailSender('bad@example.com', 'alerts@example.com')).toBe(false);
  });
  it('extracts unique HTTPS links and rejects credentials and nonstandard ports', () => {
    expect(extractJobAlertUrls('See https://jobs.example.com/a and https://jobs.example.com/a.', 'http://unsafe.example', 'https://user@jobs.example.com/x', 'https://jobs.example.com:8443/x'))
      .toEqual(['https://jobs.example.com/a']);
  });
  it('caps imported links per email', () => {
    const body = Array.from({ length: 20 }, (_, index) => 'https://jobs.example.com/' + index).join(' ');
    expect(extractJobAlertUrls(body)).toHaveLength(8);
  });
});
