import { afterEach, describe, expect, it } from 'vitest';
import { getBrowserDriver, getBrowserDriverName } from './browser-driver.js';

const originalDriver = process.env.MAXER_BROWSER_DRIVER;

afterEach(() => {
  if (originalDriver === undefined) delete process.env.MAXER_BROWSER_DRIVER;
  else process.env.MAXER_BROWSER_DRIVER = originalDriver;
});

describe('browser driver selection', () => {
  it('keeps Playwright as the default driver', () => {
    delete process.env.MAXER_BROWSER_DRIVER;
    expect(getBrowserDriverName()).toBe('playwright');
    expect(getBrowserDriver().name).toBe('playwright');
  });

  it('selects nodriver only when explicitly enabled', () => {
    process.env.MAXER_BROWSER_DRIVER = 'nodriver';
    expect(getBrowserDriverName()).toBe('nodriver');
    expect(getBrowserDriver().name).toBe('nodriver');
  });

  it('rejects unsupported driver values instead of silently falling back', () => {
    process.env.MAXER_BROWSER_DRIVER = 'unknown';
    expect(() => getBrowserDriverName()).toThrow('MAXER_BROWSER_DRIVER must be playwright or nodriver.');
  });
});
