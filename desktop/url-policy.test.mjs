import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedExternalUrl } from './url-policy.mjs';

test('allows HTTPS destinations', () => {
  assert.equal(isAllowedExternalUrl('https://example.com/jobs'), true);
});

test('allows HTTP localhost application URLs', () => {
  for (const host of ['localhost', 'ollama.localhost', '127.0.0.1', '127.0.0.2', '[::1]']) {
    assert.equal(isAllowedExternalUrl(`http://${host}:11434/`), true);
  }
});

test('rejects insecure remote URLs and non-web protocols', () => {
  assert.equal(isAllowedExternalUrl('http://example.com'), false);
  assert.equal(isAllowedExternalUrl('file:///etc/passwd'), false);
  assert.equal(isAllowedExternalUrl('javascript:alert(1)'), false);
});

test('rejects credential-bearing URLs', () => {
  assert.equal(isAllowedExternalUrl('https://user:pass@example.com'), false);
});
