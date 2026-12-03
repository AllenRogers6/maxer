import { describe, expect, it } from 'vitest';
import { parsePluginInboundMessage } from './message-schema.js';

const base = { scope: 'maxer-plugin', pluginId: 'plugin-123' };

describe('plugin inbound message schema', () => {
  it('accepts a bounded diagnostic message', () => {
    expect(parsePluginInboundMessage({
      ...base,
      type: 'diagnostic',
      event: 'plugin.error',
      message: 'Plugin callback failed.'
    })).toMatchObject({ type: 'diagnostic', event: 'plugin.error' });
  });

  it('accepts a registered page contribution for host-side validation', () => {
    expect(parsePluginInboundMessage({
      ...base,
      type: 'register-page',
      page: { id: 'overview', title: 'Overview', description: '' }
    })).toMatchObject({ type: 'register-page' });
  });

  it('accepts only enumerated RPC methods and record-shaped arguments', () => {
    expect(parsePluginInboundMessage({
      ...base,
      type: 'rpc',
      requestId: 'request-1',
      method: 'storage.set',
      args: { key: 'settings', value: { compact: true } }
    })).toMatchObject({ type: 'rpc', method: 'storage.set' });
    expect(parsePluginInboundMessage({
      ...base, type: 'rpc', requestId: 'request-3', method: 'data.planner', args: {}
    })).toMatchObject({ type: 'rpc', method: 'data.planner' });
    expect(parsePluginInboundMessage({
      ...base, type: 'rpc', requestId: 'request-4', method: 'data.networking', args: {}
    })).toMatchObject({ type: 'rpc', method: 'data.networking' });
    expect(parsePluginInboundMessage({
      ...base,
      type: 'rpc',
      requestId: 'request-2',
      method: 'filesystem.read',
      args: {}
    })).toBeNull();
  });

  it.each([
    { ...base, type: 'rpc', requestId: 'x', method: 'ui.navigate', args: [], extra: true },
    { ...base, type: 'hook-result', requestId: 'x', result: null, unexpected: true },
    { ...base, type: 'diagnostic', event: 'plugin.error', stack: 'x'.repeat(10001) },
    { ...base, type: 'rpc', requestId: '', method: 'jobs.save' },
    { ...base, type: 'rpc', requestId: 'x', method: 'jobs.save', args: [] },
    { ...base, type: 'rpc', requestId: 'x', method: 'jobs.save', args: {}, scope: 'other' },
    { ...base, type: 'register-page' }
  ])('rejects malformed or unexpected message envelopes', (message) => {
    expect(parsePluginInboundMessage(message)).toBeNull();
  });
});
