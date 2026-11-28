import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  compareSubmissionPayloadRequest,
  createSubmissionPayloadFingerprint,
  createSubmissionPayloadSnapshot,
  createSubmissionPayloadSnapshotFromRequest,
  isLikelyFinalApplicationApiPath,
  type SubmissionPayloadSnapshot
} from './application-submission-payload.js';

const secret = Buffer.alloc(32, 7);
const secretHex = secret.toString('hex');
const fingerprint = (value: string | Buffer) => createHmac('sha256', secret).update(value).digest('hex');
const fingerprintFile = (value: Buffer) => fingerprint(createHash('sha256').update(value).digest('hex'));

function createFixtureSnapshot(
  enctype: SubmissionPayloadSnapshot['enctype'],
  entries: SubmissionPayloadSnapshot['entries']
): SubmissionPayloadSnapshot {
  const value = {
    action: 'https://jobs.example.test/apply',
    method: 'POST' as const,
    enctype,
    entries
  };
  return { ...value, fingerprint: createSubmissionPayloadFingerprint(value) };
}

describe('adapter-scoped API endpoint checks during payload capture and approval', () => {
  it('uses the adapter-specific endpoint classifier at capture time', () => {
    expect(isLikelyFinalApplicationApiPath(
      'https://jobs.lever.co/api/v1/postings/123/apply',
      'lever'
    )).toBe(true);
    expect(isLikelyFinalApplicationApiPath(
      'https://jobs.lever.co/api/v1/postings/123/attachments',
      'lever'
    )).toBe(false);
    expect(isLikelyFinalApplicationApiPath(
      'https://tenant.myworkdayjobs.com/wday/cxs/tenant/site/jobApplication',
      'workday'
    )).toBe(true);
  });
});

describe('React/API JSON payload comparison', () => {
  const jsonSecretHex = Buffer.alloc(32, 31).toString('hex');
  const body = Buffer.from(JSON.stringify({
    candidate: { email: 'candidate@example.test', firstName: 'Example' },
    answers: [{ questionId: 'q1', response: 'Yes' }, { questionId: 'q2', response: false }]
  }));
  const request = {
    url: 'https://jobs.example.test/api/application/submit',
    method: 'POST',
    contentType: 'application/json; charset=utf-8',
    body
  };

  it('only classifies application/candidacy endpoints and rejects upload or background endpoints', () => {
    expect(isLikelyFinalApplicationApiPath('https://jobs.example.test/api/applications/123/submit')).toBe(true);
    expect(isLikelyFinalApplicationApiPath('https://jobs.example.test/api/jobs/123/apply')).toBe(true);
    expect(isLikelyFinalApplicationApiPath('https://jobs.example.test/api/candidates/123/application')).toBe(true);
    expect(isLikelyFinalApplicationApiPath('https://jobs.example.test/api/application/upload')).toBe(false);
    expect(isLikelyFinalApplicationApiPath('https://jobs.example.test/api/profile/save')).toBe(false);
    expect(isLikelyFinalApplicationApiPath('https://jobs.example.test/graphql')).toBe(false);
    expect(isLikelyFinalApplicationApiPath('http://jobs.example.test/api/apply')).toBe(false);
  });

  it('captures bounded JSON fields as HMAC-only fingerprints', () => {
    const snapshot = createSubmissionPayloadSnapshotFromRequest(request, jsonSecretHex);
    expect(snapshot).toMatchObject({ action: request.url, method: 'POST', enctype: 'application/json' });
    expect(snapshot?.entries.map((entry) => entry.name)).toEqual([
      'payload.answers[0].questionId',
      'payload.answers[0].response',
      'payload.answers[1].questionId',
      'payload.answers[1].response',
      'payload.candidate.email',
      'payload.candidate.firstName'
    ]);
    expect(JSON.stringify(snapshot)).not.toContain('candidate@example.test');
    expect(JSON.stringify(snapshot)).not.toContain('Example');
  });

  it('rejects byte changes even when parsed JSON values are equivalent', () => {
    const snapshot = createSubmissionPayloadSnapshotFromRequest(request, jsonSecretHex);
    expect(snapshot).not.toBeNull();
    const changedBytes = Buffer.from(JSON.stringify({
      answers: [{ questionId: 'q1', response: 'Yes' }, { questionId: 'q2', response: false }],
      candidate: { email: 'candidate@example.test', firstName: 'Example' }
    }, null, 2));
    expect(compareSubmissionPayloadRequest({ ...request, body: changedBytes }, snapshot!, jsonSecretHex).matched).toBe(false);
  });

  it('accepts only the exact JSON endpoint and body after review', () => {
    const snapshot = createSubmissionPayloadSnapshotFromRequest(request, jsonSecretHex);
    expect(snapshot).not.toBeNull();
    expect(compareSubmissionPayloadRequest(request, snapshot!, jsonSecretHex).matched).toBe(true);
    const changedBody = Buffer.from(JSON.stringify({
      candidate: { email: 'candidate@example.test', firstName: 'Changed' },
      answers: [{ questionId: 'q1', response: 'Yes' }, { questionId: 'q2', response: false }]
    }));
    expect(compareSubmissionPayloadRequest({ ...request, body: changedBody }, snapshot!, jsonSecretHex).matched).toBe(false);
    expect(compareSubmissionPayloadRequest({ ...request, url: 'https://jobs.example.test/api/application/different' }, snapshot!, jsonSecretHex).matched).toBe(false);
  });

  it('rejects malformed, deeply nested, empty, and unsupported JSON payloads', () => {
    expect(createSubmissionPayloadSnapshotFromRequest({ ...request, body: Buffer.from('{') }, jsonSecretHex)).toBeNull();
    expect(createSubmissionPayloadSnapshotFromRequest({ ...request, body: Buffer.from('{}') }, jsonSecretHex)).toBeNull();
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let depth = 0; depth < 12; depth += 1) {
      const nested: Record<string, unknown> = {};
      cursor.child = nested;
      cursor = nested;
    }
    cursor.value = 'too deep';
    expect(createSubmissionPayloadSnapshotFromRequest({ ...request, body: Buffer.from(JSON.stringify(deep)) }, jsonSecretHex)).toBeNull();
    expect(createSubmissionPayloadSnapshotFromRequest({ ...request, contentType: 'application/cbor' }, jsonSecretHex)).toBeNull();
    expect(createSubmissionPayloadSnapshotFromRequest({ ...request, url: 'http://jobs.example.test/api/submit' }, jsonSecretHex)).toBeNull();
  });
});

describe('application submission payload gate', () => {
  it('signs browser-captured values locally without retaining plaintext in the snapshot', () => {
    const file = Buffer.from('resume bytes');
    const captured = {
      action: 'https://jobs.example.test/apply',
      method: 'POST' as const,
      enctype: 'multipart/form-data' as const,
      entries: [
        { name: 'screening', kind: 'text' as const, value: 'I confirm this is my answer.' },
        {
          name: 'resume',
          kind: 'file' as const,
          sha256: createHash('sha256').update(file).digest('hex'),
          filename: 'resume.pdf',
          sizeBytes: file.length,
          contentType: 'application/pdf'
        },
        {
          name: 'optional_attachment',
          kind: 'file' as const,
          sha256: createHash('sha256').update(Buffer.alloc(0)).digest('hex'),
          filename: '',
          sizeBytes: 0,
          contentType: 'application/octet-stream'
        }
      ]
    };
    const snapshot = createSubmissionPayloadSnapshot(captured, secretHex);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.entries[0]!.fingerprint).toBe(fingerprint('I confirm this is my answer.'));
    expect(snapshot!.entries[1]!.fingerprint).toBe(fingerprintFile(file));
    expect(snapshot!.entries[2]!.fingerprint).toBe(fingerprintFile(Buffer.alloc(0)));
    expect(JSON.stringify(snapshot)).not.toContain('I confirm this is my answer.');
  });

  it('matches the exact url-encoded form payload, including repeated fields', () => {
    const expected = createFixtureSnapshot('application/x-www-form-urlencoded', [
      { name: 'first_name', kind: 'text', fingerprint: fingerprint('Ada') },
      { name: 'skills[]', kind: 'text', fingerprint: fingerprint('TypeScript') },
      { name: 'skills[]', kind: 'text', fingerprint: fingerprint('Security') },
      { name: 'csrf_token', kind: 'text', fingerprint: fingerprint('one-time-token') }
    ]);
    const body = Buffer.from(new URLSearchParams([
      ['first_name', 'Ada'],
      ['skills[]', 'TypeScript'],
      ['skills[]', 'Security'],
      ['csrf_token', 'one-time-token']
    ]).toString());

    expect(compareSubmissionPayloadRequest({
      url: expected.action,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded; charset=UTF-8',
      body
    }, expected, secretHex)).toEqual({ matched: true, reason: null });
    const reordered = Buffer.from(new URLSearchParams([
      ['skills[]', 'TypeScript'],
      ['first_name', 'Ada'],
      ['skills[]', 'Security'],
      ['csrf_token', 'one-time-token']
    ]).toString());
    expect(compareSubmissionPayloadRequest({
      url: expected.action,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      body: reordered
    }, expected, secretHex).matched).toBe(false);
  });

  it('matches multipart fields and the exact attachment bytes', () => {
    const file = Buffer.from('%PDF-1.7\nresume payload\r\n--maxer-test-boundaryX-not-a-boundary\n%%EOF', 'utf8');
    const expected = createFixtureSnapshot('multipart/form-data', [
      { name: 'name', kind: 'text', fingerprint: fingerprint('Ada Lovelace') },
      {
        name: 'resume',
        kind: 'file',
        fingerprint: fingerprintFile(file),
        filename: 'resume.pdf',
        sizeBytes: file.length,
        contentType: 'application/pdf'
      }
    ]);
    const boundary = 'maxer-test-boundary';
    const body = Buffer.concat([
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="name"\r\n\r\nAda Lovelace\r\n'),
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="resume"; filename="resume.pdf"\r\nContent-Type: application/pdf\r\n\r\n'),
      file,
      Buffer.from('\r\n--' + boundary + '--\r\n')
    ]);

    expect(compareSubmissionPayloadRequest({
      url: expected.action,
      method: 'POST',
      contentType: 'multipart/form-data; boundary=' + boundary,
      body
    }, expected, secretHex)).toEqual({ matched: true, reason: null });
    const changedFileBody = Buffer.concat([
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="name"\r\n\r\nAda Lovelace\r\n'),
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="resume"; filename="resume.pdf"\r\nContent-Type: application/pdf\r\n\r\n'),
      Buffer.from('%PDF-1.7\nchanged resume\n%%EOF', 'utf8'),
      Buffer.from('\r\n--' + boundary + '--\r\n')
    ]);
    expect(compareSubmissionPayloadRequest({
      url: expected.action,
      method: 'POST',
      contentType: 'multipart/form-data; boundary=' + boundary,
      body: changedFileBody
    }, expected, secretHex).matched).toBe(false);
  });

  it('rejects changed, missing, and unexpected fields', () => {
    const expected = createFixtureSnapshot('application/x-www-form-urlencoded', [
      { name: 'country', kind: 'text', fingerprint: fingerprint('United States') },
      { name: 'work_authorized', kind: 'text', fingerprint: fingerprint('Yes') }
    ]);
    const changed = Buffer.from(new URLSearchParams([
      ['country', 'United States'],
      ['work_authorized', 'No']
    ]).toString());
    const extra = Buffer.from(new URLSearchParams([
      ['country', 'United States'],
      ['work_authorized', 'Yes'],
      ['marketing_opt_in', 'true']
    ]).toString());

    for (const body of [changed, extra]) {
      expect(compareSubmissionPayloadRequest({
        url: expected.action,
        method: 'POST',
        contentType: 'application/x-www-form-urlencoded',
        body
      }, expected, secretHex).matched).toBe(false);
    }
  });

  it('rejects a changed destination, method, encoding, and malformed bodies', () => {
    const expected = createFixtureSnapshot('application/x-www-form-urlencoded', [
      { name: 'candidate', kind: 'text', fingerprint: fingerprint('Ada') }
    ]);
    const request = {
      url: expected.action,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      body: Buffer.from('candidate=Ada')
    };
    expect(compareSubmissionPayloadRequest({ ...request, url: 'https://jobs.example.test/other' }, expected, secretHex).matched).toBe(false);
    expect(compareSubmissionPayloadRequest({ ...request, method: 'PUT' }, expected, secretHex).matched).toBe(false);
    expect(compareSubmissionPayloadRequest({ ...request, contentType: 'application/json' }, expected, secretHex).matched).toBe(false);
    expect(compareSubmissionPayloadRequest({ ...request, body: Buffer.from([0xff, 0xfe]) }, expected, secretHex).matched).toBe(false);
  });

  it('rejects a modified or unkeyed review snapshot', () => {
    const expected = createFixtureSnapshot('application/x-www-form-urlencoded', [
      { name: 'candidate', kind: 'text', fingerprint: fingerprint('Ada') }
    ]);
    const tampered = { ...expected, entries: [{ ...expected.entries[0]!, fingerprint: fingerprint('Grace') }] };
    expect(compareSubmissionPayloadRequest({
      url: expected.action,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      body: Buffer.from('candidate=Ada')
    }, tampered, secretHex).matched).toBe(false);
    expect(compareSubmissionPayloadRequest({
      url: expected.action,
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      body: Buffer.from('candidate=Ada')
    }, expected, 'invalid').matched).toBe(false);
  });
});
