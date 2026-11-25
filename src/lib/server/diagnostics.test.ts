import { describe, expect, it } from 'vitest';
import { sanitizeDiagnosticDetails, sanitizeDiagnosticExceptionMessage, sanitizeDiagnosticStack, sanitizeDiagnosticText, summarizeConsoleError } from './diagnostics.js';

describe('diagnostic redaction', () => {
  it('extracts safe exception details and stack frames from string-based console errors', () => {
    const summary = summarizeConsoleError([
      '[vite] Internal server error: Cannot read properties of undefined (reading \'profile\')',
      '    at load (+page.server.ts:42:9)',
      '    at processTicksAndRejections (node:internal/process/task_queues:105:5)'
    ]);
    expect(summary.name).toBe('TypeError');
    expect(summary.message).toBe("Cannot read properties of undefined (reading 'profile')");
    expect(summary.stack).toContain('+page.server.ts:42:9');
    expect(summary.stack).not.toContain('/home/');
  });

  it('summarizes Error-like objects and nested causes without emitting their raw messages', () => {
    const summary = summarizeConsoleError([{
      name: 'Error',
      message: 'Private employer applicant data',
      stack: 'Error: private data\n    at load (+page.server.ts:85:11)',
      cause: { name: 'Error', message: 'Internal database failure', code: 'SQLITE_BUSY' }
    }]);
    expect(summary.name).toBe('Error');
    expect(summary.message).toBe('Error (SQLITE_BUSY)');
    expect(summary.code).toBe('SQLITE_BUSY');
    expect(summary.stack).toContain('+page.server.ts:85:11');
    expect(summary.causes).toEqual(['Error']);
    expect(summary.argumentShapes).toEqual(['Object<name,message,stack,cause>']);
    expect(JSON.stringify(summary)).not.toContain('Private employer');
  });

  it('prints only sanitized excerpts from string-based console errors', () => {
    const summary = summarizeConsoleError([
      'Failed for "Morgan Lee" at /home/morgan/maxer/src/private.ts; contact alex@example.com',
      'token=secret-value'
    ]);
    expect(summary.sanitizedText).not.toContain('Morgan Lee');
    expect(summary.sanitizedText).not.toContain('/home/morgan');
    expect(summary.sanitizedText).not.toContain('alex@example.com');
    expect(summary.sanitizedText).not.toContain('secret-value');
    expect(summary.sanitizedText).toContain('[redacted-email]');
  });

  it('withholds arbitrary string-based console errors while retaining safe system codes', () => {
    const summary = summarizeConsoleError(['Database failure for applicant Morgan Smith', 'SQLITE_BUSY']);
    expect(summary.sanitizedText).not.toContain('Morgan Smith');
    expect(summary.name).toBe('Error');
    expect(summary.message).toBe('Error (SQLITE_BUSY)');
    expect(summary.code).toBe('SQLITE_BUSY');
    expect(JSON.stringify(summary)).not.toContain('Morgan Smith');
  });

  it('removes ANSI terminal formatting from diagnostic excerpts', () => {
    expect(sanitizeDiagnosticText('\u001b[1m\u001b[31m500\u001b[39m\u001b[22m GET /')).toBe('500 GET /');
  });

  it('removes email addresses, phone numbers, bearer tokens, URLs and local paths', () => {
    const input = [
      'login failed for alex@example.com',
      'phone +1 (612) 555-0199',
      'Authorization: Bearer abcdefghijklmnopqrstuvwxyz1234567890',
      'token=secret-value',
      'https://example.test/private/user/123?access_token=private',
      '/home/alex/.local/share/maxer/private.sqlite'
    ].join(' ');
    const output = sanitizeDiagnosticText(input);
    expect(output).not.toContain('alex@example.com');
    expect(output).not.toContain('555-0199');
    expect(output).not.toContain('abcdefghijklmnopqrstuvwxyz1234567890');
    expect(output).not.toContain('secret-value');
    expect(output).not.toContain('/private/user/123');
    expect(output).not.toContain('/home/alex');
    expect(sanitizeDiagnosticText('Worker path /tmp/maxer-private/profile/browser.sock').toLowerCase()).not.toContain('/tmp/maxer-private');
  });

  it('recursively removes sensitive keys and redacts sensitive values', () => {
    const details = sanitizeDiagnosticDetails({
      provider: 'greenhouse',
      status: 500,
      email: 'alex@example.com',
      answer: 'private response',
      nested: { accessToken: 'private', category: 'validation', message: 'Request failed for user alex@example.com' }
    }) as Record<string, unknown>;
    expect(details).toEqual({
      provider: 'greenhouse',
      status: 500,
      nested: { category: 'validation' }
    });
  });

  it('bounds arrays, objects and depth', () => {
    const result = sanitizeDiagnosticDetails({
      items: Array.from({ length: 60 }, (_, index) => index),
      nested: { deep: { deeper: { deepest: { value: 'ignored' } } } }
    }) as Record<string, unknown>;
    expect((result.items as unknown[]).length).toBe(30);
    expect(JSON.stringify(result)).not.toContain('"value"');
  });

  it('masks quoted dynamic values in exception messages', () => {
    const output = sanitizeDiagnosticText('Locator.fill("Morgan Lee") failed for field "email"');
    expect(output).not.toContain('Morgan Lee');
    expect(output).not.toContain('"email"');
  });

  it('redacts credentials when the authorization scheme and token are separated by whitespace', () => {
    const output = sanitizeDiagnosticText('authorization=Bearer abcdefghijklmnopqrstuv access_token=anothersecret');
    expect(output).not.toContain('abcdefghijklmnopqrstuv');
    expect(output).not.toContain('anothersecret');
  });

  it('redacts personal names following identity labels in free-form diagnostic text', () => {
    const output = sanitizeDiagnosticText('Failure for applicant Morgan Smith; user is Alex Morgan; contact: Riley Chen');
    expect(output).not.toContain('Morgan Smith');
    expect(output).not.toContain('Alex Morgan');
    expect(output).not.toContain('Riley Chen');
    expect(output.match(/\[redacted-name\]/g)).toHaveLength(3);
  });

  it('removes personal-name fields from nested diagnostic metadata', () => {
    const output = sanitizeDiagnosticDetails({ provider: 'greenhouse', candidateName: 'Alex Morgan', firstName: 'Alex', fieldCount: 4 }) as Record<string, unknown>;
    expect(output).toEqual({ provider: 'greenhouse', fieldCount: 4 });
  });

  it('redacts authorization bearer tokens and access-token assignments', () => {
    const output = sanitizeDiagnosticText('authorization=Bearer abcdefghijklmnopqrstuv access_token=anothersecret');
    expect(output).not.toContain('abcdefghijklmnopqrstuv');
    expect(output).not.toContain('anothersecret');
  });

  it('redacts user and session identifiers from nested detail keys', () => {
    const output = sanitizeDiagnosticDetails({ requestId: 'request-123', userId: 'user-123', profileId: 7, provider: 'playwright' }) as Record<string, unknown>;
    expect(output).toEqual({ provider: 'playwright' });
  });
  it('keeps sanitized stack frames while removing source paths and exception values', () => {
    const stack = sanitizeDiagnosticStack([
      'Error: private email alex@example.com',
      '    at fill (/home/alex/maxer/src/browser.ts:42:9)',
      '    at processTicksAndRejections (node:internal/process/task_queues:105:5)'
    ].join('\n'));
    expect(stack).toContain('browser.ts:42:9');
    expect(stack).toContain('processTicksAndRejections');
    expect(stack).not.toContain('/home/alex');
    expect(stack).not.toContain('alex@example.com');
  });

  it('drops unrecognized strings from structured metadata', () => {
    const output = sanitizeDiagnosticDetails({
      provider: 'playwright',
      fieldValue: 'Morgan Lee',
      candidateName: 'Morgan Lee',
      arbitraryText: 'private value',
      responseStatus: 422,
      requestMime: 'application/pdf'
    }) as Record<string, unknown>;
    expect(output).toEqual({ provider: 'playwright', responseStatus: 422, requestMime: 'application/pdf' });
  });
  it('withholds arbitrary exception messages while preserving safe technical errors and codes', () => {
    expect(sanitizeDiagnosticExceptionMessage('Error', 'Failed while processing candidate Morgan Lee')).toBe('Exception message withheld to protect personal data.');
    expect(sanitizeDiagnosticExceptionMessage('TimeoutError', 'Timeout 30000ms exceeded')).toBe('Timeout 30000ms exceeded');
    expect(sanitizeDiagnosticExceptionMessage('Error', 'A private failure', 'ECONNRESET')).toBe('Error (ECONNRESET)');
  });
  it('validates exception labels and strings inside diagnostic arrays', () => {
    const output = sanitizeDiagnosticDetails({
      items: ['Alex Morgan', 4],
      causes: ['TypeError', 'MorganError'],
      codes: ['ECONNRESET', 'MORGAN_SMITH_123'],
      errorType: 'AlexError',
      errorCode: 'MORGAN_SMITH_123'
    }) as Record<string, unknown>;
    expect(output).toEqual({ items: [4], causes: ['TypeError'], codes: ['ECONNRESET'] });
  });

  it('never retains form answers, resume text, or cover-letter content in diagnostic metadata', () => {
    const documentText = 'Private resume accomplishment from the candidate document.';
    const formAnswer = 'Private answer to work authorization question.';
    const coverLetter = 'Private cover letter paragraph with candidate details.';
    const output = sanitizeDiagnosticDetails({
      provider: 'playwright',
      resumeText: documentText,
      documentContent: documentText,
      coverLetterText: coverLetter,
      formData: { authorization: formAnswer },
      fieldValue: formAnswer,
      questionValue: formAnswer,
      status: 422
    });
    const serialized = JSON.stringify(output);
    expect(serialized).not.toContain(documentText);
    expect(serialized).not.toContain(formAnswer);
    expect(serialized).not.toContain(coverLetter);
    expect(output).toEqual({ provider: 'playwright', status: 422 });
  });

  it('does not retain unvalidated exception metadata labels', () => {
    const output = sanitizeDiagnosticDetails({
      exceptionName: 'TypeError',
      exceptionType: 'MorganSmith',
      errorType: 'AlexError',
      provider: 'playwright'
    }) as Record<string, unknown>;
    expect(output).toEqual({ exceptionName: 'TypeError', provider: 'playwright' });
  });

  it('rejects personal identifiers masquerading as exception names or error codes', () => {
    expect(sanitizeDiagnosticExceptionMessage('Morgan Smith', 'private details', 'MORGAN_SMITH_123')).toBe('Exception message withheld to protect personal data.');
    expect(sanitizeDiagnosticExceptionMessage('Elizabeth', 'private details', 'ELIZABETH_SMITH')).toBe('Exception message withheld to protect personal data.');
    expect(sanitizeDiagnosticExceptionMessage('TypeError', 'private details', 'ECONNRESET')).toBe('TypeError (ECONNRESET)');
  });
});