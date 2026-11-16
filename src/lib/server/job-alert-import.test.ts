import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { extractJobAlertUrls, isAllowedEmailSender, normalizeEmailSender, parseRawEmailMessage } from './job-alert-import.js';
import { hasValidBearerToken } from './external-import-auth.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-email-import-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});
afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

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
  it('parses raw RFC 822 email headers and plain text links', () => {
    const parsed = parseRawEmailMessage([
      'From: Job Alerts <alerts@example.com>',
      'Subject: =?UTF-8?Q?New_roles_=E2=80=94_Minneapolis?=',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'New role: https://jobs.example.com/role/42'
    ].join('\r\n'));
    expect(parsed.sender).toContain('alerts@example.com');
    expect(parsed.subject).toContain('New roles');
    expect(parsed.text).toContain('https://jobs.example.com/role/42');
  });
  it('parses multipart quoted-printable messages and ignores attachments', () => {
    const parsed = parseRawEmailMessage([
      'From: alerts@example.com',
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="maxer-boundary"',
      '',
      '--maxer-boundary',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'A role in Minneapolis=3A https://jobs.example.com/role/7',
      '--maxer-boundary',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p><a href="https://jobs.example.com/role/7">Open job</a></p>',
      '--maxer-boundary',
      'Content-Type: application/pdf',
      'Content-Disposition: attachment; filename="job.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      'c2VjcmV0',
      '--maxer-boundary--'
    ].join('\r\n'));
    expect(parsed.text).toContain('role in Minneapolis:');
    expect(parsed.html).toContain('Open job');
    expect(parsed.text).not.toContain('secret');
  });
});

describe('external import authentication', () => {
  it('requires high-entropy bearer secrets and checks them in constant time', () => {
    expect(hasValidBearerToken('Bearer short', 'short')).toBe(false);
    const token = 'a'.repeat(64);
    expect(hasValidBearerToken('Bearer ' + token, token)).toBe(true);
    expect(hasValidBearerToken('Bearer ' + 'b'.repeat(64), token)).toBe(false);
    expect(hasValidBearerToken(null, token)).toBe(false);
  });
});
