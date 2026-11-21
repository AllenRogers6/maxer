import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { getBrowserDriver, getBrowserDriverName } from './browser-driver.js';

const originalDriver = process.env.MAXER_BROWSER_DRIVER;

afterEach(() => {
  if (originalDriver === undefined) delete process.env.MAXER_BROWSER_DRIVER;
  else process.env.MAXER_BROWSER_DRIVER = originalDriver;
});

describe('browser driver selection', () => {
  it('keeps the payload signing key outside employer-page JavaScript', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const capture = source.slice(
      source.indexOf('async captureSubmissionPayload(selector'),
      source.indexOf('async armSubmissionPayloadGate(snapshot')
    );
    expect(capture).toContain('crypto.subtle.digest');
    expect(capture).not.toContain('crypto.subtle.importKey');
    expect(capture).not.toContain('keyHex');
    expect(source).toContain('compareSubmissionPayloadRequest');
    expect(source).toContain("context.routeWebSocket('**/*'");
    expect(source).toContain('submissionPayloadGate.blockWebSocketMessage()');
    expect(source).toContain('server.send(message)');
    expect(source).toContain('A second employer request could not be confirmed blocked');
    expect(source).toContain("gate.status = 'uncertain'");
  });

  it('keeps Nodriver automatic submission disabled until it can inspect request bodies', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const nodriverPage = source.slice(
      source.indexOf('class NodriverPage'),
      source.indexOf('class NodriverBrowserDriver')
    );
    expect(nodriverPage).toContain('supported: false');
    expect(nodriverPage).toContain('does not yet expose outgoing request-body interception');
  });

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
