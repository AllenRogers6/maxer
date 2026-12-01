import { afterEach, describe, expect, it, vi } from 'vitest';
import { ICON_STORAGE_KEY } from './icons.js';
import { subscribeIconPreferences } from './icon-runtime.js';

describe('shared icon preference runtime', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    for (const key of ['maxer-icons-change', 'storage']) {
      callbacks.get(key)?.(new Event(key) as StorageEvent);
    }
    callbacks.clear();
    if (originalWindow) Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
    else Reflect.deleteProperty(globalThis, 'window');
  });

  let callbacks = new Map<string, EventListener>();
  let storedValue: string | null = null;
  type Subscriber = Parameters<typeof subscribeIconPreferences>[0];
  let getItem: ReturnType<typeof vi.fn>;

  function installWindow(): void {
    callbacks = new Map();
    getItem = vi.fn<(key: string) => string | null>((key) => key === ICON_STORAGE_KEY ? storedValue : null);
    const storage = { getItem };
    const windowStub = {
      localStorage: storage,
      addEventListener: vi.fn<(name: string, listener: EventListener) => void>((name, listener) => { callbacks.set(name, listener); }),
      removeEventListener: vi.fn<(name: string) => void>((name) => { callbacks.delete(name); })
    } as unknown as Window;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: windowStub });
  }

  it('loads preferences once for multiple icons and notifies all subscribers together', () => {
    installWindow();
    storedValue = JSON.stringify({ style: 'sharp', jobs: 'manage_search' });
    const first = vi.fn<Subscriber>();
    const second = vi.fn<Subscriber>();

    const unsubscribeFirst = subscribeIconPreferences(first);
    const unsubscribeSecond = subscribeIconPreferences(second);

    expect(getItem).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenLastCalledWith(expect.objectContaining({ style: 'sharp', jobs: 'manage_search' }));
    expect(second).toHaveBeenLastCalledWith(expect.objectContaining({ style: 'sharp', jobs: 'manage_search' }));
    expect(callbacks.size).toBe(2);

    storedValue = JSON.stringify({ style: 'outlined', jobs: 'search' });
    callbacks.get('maxer-icons-change')?.(new Event('maxer-icons-change'));

    expect(getItem).toHaveBeenCalledTimes(2);
    expect(first).toHaveBeenLastCalledWith(expect.objectContaining({ style: 'outlined', jobs: 'search' }));
    expect(second).toHaveBeenLastCalledWith(expect.objectContaining({ style: 'outlined', jobs: 'search' }));

    unsubscribeFirst();
    unsubscribeSecond();
    expect(callbacks.size).toBe(0);
  });

  it('refreshes the shared preference cache when another tab changes icon settings', () => {
    installWindow();
    storedValue = JSON.stringify({ style: 'rounded' });
    const subscriber = vi.fn<Subscriber>();
    const unsubscribe = subscribeIconPreferences(subscriber);

    storedValue = JSON.stringify({ style: 'outlined' });
    const storageEvent = Object.assign(new Event('storage'), { key: ICON_STORAGE_KEY });
    callbacks.get('storage')?.(storageEvent);

    expect(subscriber).toHaveBeenLastCalledWith(expect.objectContaining({ style: 'outlined' }));
    unsubscribe();
  });
});
