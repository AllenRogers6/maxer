import { describe, expect, it } from 'vitest';
import { BrowserSessionManager } from './browser-session-manager.js';

describe('browser session manager', () => {
  it('tracks one active session and refuses to clear a replacement session', () => {
    const manager = new BrowserSessionManager<{ id: string }, string>();
    const first = { id: 'first' };
    const second = { id: 'second' };
    manager.activeSession = first;
    expect(manager.isActive(first)).toBe(true);
    expect(manager.clear(second)).toBeNull();
    expect(manager.activeSession).toBe(first);
    expect(manager.clear(first)).toBe(first);
    expect(manager.activeSession).toBeNull();
  });

  it('deduplicates start work and clears only the matching start promise', async () => {
    const manager = new BrowserSessionManager<{ id: string }, string>();
    let finish!: (value: string) => void;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    expect(manager.begin(pending)).toBe(pending);
    expect(manager.startingSession).toBe(pending);
    finish('ready');
    await pending;
    await Promise.resolve();
    expect(manager.startingSession).toBeNull();
  });
});
