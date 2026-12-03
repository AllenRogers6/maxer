import { describe, expect, it } from 'vitest';
import { createPluginSandboxDocument } from './sandbox.js';

describe('plugin sandbox document', () => {
  it('loads submitted code only through an encoded data script and blocks network access', () => {
    const source = `Maxer.registerPage({ id: 'demo', title: 'Demo', render: () => {} });</script><img src=x onerror=alert(1)>`;
    const document = createPluginSandboxDocument(source);
    expect(document).toContain(encodeURIComponent(source));
    expect(document).toContain("default-src 'none'");
    expect(document).toContain("connect-src 'none'");
    expect(document).toContain("style-src 'unsafe-inline' data:");
    expect(document).toContain('pluginAssets');
    expect(document).toContain('assets: Object.freeze');
    expect(document).toContain("frame-src 'none'");
    expect(document).toContain("form-action 'none'");
    expect(document).toContain("object-src 'none'");
    expect(document).not.toContain(source);
  });

  it('exposes new data domains through separately permission-gated RPC calls', () => {
    const document = createPluginSandboxDocument('');
    expect(document).toContain("planner: () => request('data.planner')");
    expect(document).toContain("networking: () => request('data.networking')");
  });

  it('keeps empty code from producing an executable plugin script URL', () => {
    const document = createPluginSandboxDocument('');
    expect(document).not.toContain('data:text/javascript');
  });
});
