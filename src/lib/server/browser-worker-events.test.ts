import { describe, expect, it, vi } from 'vitest';
import { BrowserWorkerEventChannel } from './browser-worker-events.js';

const sessionA = '10000000-0000-4000-8000-000000000001';
const sessionB = '20000000-0000-4000-8000-000000000002';

describe('Nodriver browser event channel', () => {
  it('routes navigation and response events to the matching session', () => {
    const channel = new BrowserWorkerEventChannel();
    const navigationA = vi.fn<() => void>();
    const responseA = vi.fn<(status: number) => void>();
    const navigationB = vi.fn<() => void>();
    const responseB = vi.fn<(status: number) => void>();
    channel.subscribe(sessionA, { onNavigation: navigationA, onRelevantResponse: responseA });
    channel.subscribe(sessionB, { onNavigation: navigationB, onRelevantResponse: responseB });

    expect(channel.dispatch({ sessionId: sessionA, type: 'navigation' })).toBe(true);
    expect(channel.dispatch({ sessionId: sessionA, type: 'response', status: 422 })).toBe(true);
    expect(navigationA).toHaveBeenCalledOnce();
    expect(responseA).toHaveBeenCalledWith(422);
    expect(navigationB).not.toHaveBeenCalled();
    expect(responseB).not.toHaveBeenCalled();
  });

  it('rejects malformed, oversized, and unknown event envelopes', () => {
    const channel = new BrowserWorkerEventChannel();
    expect(channel.dispatch({ sessionId: sessionA, type: 'navigation', url: 'https://example.test' })).toBe(false);
    expect(channel.dispatch({ sessionId: sessionA, type: 'response', status: 700 })).toBe(false);
    expect(channel.dispatch({ sessionId: 'not-a-session', type: 'navigation' })).toBe(false);
    expect(channel.dispatch({ sessionId: sessionA, type: 'unknown' })).toBe(false);
    expect(channel.dispatch(null)).toBe(false);
  });

  it('removes listeners on cleanup', () => {
    const channel = new BrowserWorkerEventChannel();
    const onNavigation = vi.fn<() => void>();
    const unsubscribe = channel.subscribe(sessionA, { onNavigation });
    unsubscribe();
    channel.dispatch({ sessionId: sessionA, type: 'navigation' });
    expect(onNavigation).not.toHaveBeenCalled();
  });
});
