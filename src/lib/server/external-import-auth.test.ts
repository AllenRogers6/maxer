import { describe, expect, it } from 'vitest';
import { hasValidBearerToken, readBoundedRequestText } from './external-import-auth.js';

const token = 'maxer-external-import-token-0123456789';

describe('external import bearer authentication', () => {
  it('requires a configured token with sufficient entropy and an exact Bearer scheme', () => {
    expect(hasValidBearerToken('Bearer ' + token, token)).toBe(true);
    expect(hasValidBearerToken('bearer ' + token, token)).toBe(false);
    expect(hasValidBearerToken(token, token)).toBe(false);
    expect(hasValidBearerToken('Bearer ' + token, undefined)).toBe(false);
    expect(hasValidBearerToken('Bearer ' + token, 'short-token')).toBe(false);
  });

  it('trims configured and supplied token whitespace but rejects wrong tokens and lengths', () => {
    expect(hasValidBearerToken('Bearer   ' + token + '  ', '  ' + token + '  ')).toBe(true);
    expect(hasValidBearerToken('Bearer ' + token + 'x', token)).toBe(false);
    expect(hasValidBearerToken('Bearer ' + token.slice(1), token)).toBe(false);
    expect(hasValidBearerToken('Basic ' + token, token)).toBe(false);
  });
});

describe('bounded external import request bodies', () => {
  it('reads a body at the exact byte limit and supports an empty body', async () => {
    const exact = new Request('http://127.0.0.1/import', {
      method: 'POST',
      body: '12345678'
    });
    expect(await readBoundedRequestText(exact, 8)).toBe('12345678');

    const empty = new Request('http://127.0.0.1/import', { method: 'POST' });
    expect(await readBoundedRequestText(empty, 0)).toBe('');
  });

  it('rejects a declared content length before reading the body', async () => {
    const request = new Request('http://127.0.0.1/import', {
      method: 'POST',
      headers: { 'content-length': '9' },
      body: '123456789'
    });
    await expect(readBoundedRequestText(request, 8)).rejects.toThrow('Request body is too large.');
  });

  it('enforces the byte limit while streaming even without a content-length header', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('1234'));
        controller.enqueue(new TextEncoder().encode('5678'));
        controller.enqueue(new TextEncoder().encode('9'));
      },
      cancel() {
        cancelled = true;
      }
    });
    const request = {
      headers: new Headers(),
      body
    } as unknown as Request;

    await expect(readBoundedRequestText(request, 8)).rejects.toThrow('Request body is too large.');
    expect(cancelled).toBe(true);
  });

  it('decodes UTF-8 characters split across stream chunks without corrupting text', async () => {
    const bytes = new TextEncoder().encode('Candidate 🌎 profile');
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 11));
        controller.enqueue(bytes.subarray(11, 13));
        controller.enqueue(bytes.subarray(13));
        controller.close();
      }
    });
    const request = { headers: new Headers(), body } as unknown as Request;
    expect(await readBoundedRequestText(request, bytes.length)).toBe('Candidate 🌎 profile');
  });
});
