import { describe, expect, it } from 'vitest';
import { isAllowedLocalMutationOrigin } from './request-origin.js';

describe('local mutation origin validation', () => {
  it('accepts an exact loopback origin', () => {
    expect(isAllowedLocalMutationOrigin('http://127.0.0.1:5173', 'http:', '127.0.0.1:5173')).toBe(true);
  });

  it('accepts loopback hostname aliases on the same scheme and port', () => {
    expect(isAllowedLocalMutationOrigin('http://localhost:5173', 'http:', '127.0.0.1:5173')).toBe(true);
    expect(isAllowedLocalMutationOrigin('http://[::1]:5173', 'http:', 'localhost:5173')).toBe(true);
  });

  it('rejects non-loopback origins and hosts', () => {
    expect(isAllowedLocalMutationOrigin('https://attacker.example:5173', 'http:', '127.0.0.1:5173')).toBe(false);
    expect(isAllowedLocalMutationOrigin('http://127.0.0.1:5173', 'http:', 'attacker.example:5173')).toBe(false);
  });

  it('rejects mismatched schemes and ports', () => {
    expect(isAllowedLocalMutationOrigin('https://localhost:5173', 'http:', '127.0.0.1:5173')).toBe(false);
    expect(isAllowedLocalMutationOrigin('http://localhost:4321', 'http:', '127.0.0.1:5173')).toBe(false);
  });

  it('rejects missing, opaque, and non-origin Origin values', () => {
    expect(isAllowedLocalMutationOrigin(null, 'http:', '127.0.0.1:5173')).toBe(false);
    expect(isAllowedLocalMutationOrigin('null', 'http:', '127.0.0.1:5173')).toBe(false);
    expect(isAllowedLocalMutationOrigin('http://localhost:5173/path', 'http:', '127.0.0.1:5173')).toBe(false);
  });
});
