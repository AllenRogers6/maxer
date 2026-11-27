import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPinnedPublicWithRedirects, isPublicUnicastAddress } from './secure-public-fetch.js';

afterEach(() => vi.unstubAllGlobals());

describe('per-hop public redirect validation', () => {
  it('rejects a redirect to a private numeric address before making the second request', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('', {
      status: 302,
      headers: { location: 'https://2130706433/admin' }
    }));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchPinnedPublicWithRedirects(
      'https://jobs.example.test/apply',
      {},
      4,
      (url) => url.hostname === 'jobs.example.test'
    )).rejects.toThrow(/untrusted host/i);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('revalidates and resolves each allowed redirect hop', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response('', { status: 302, headers: { location: '/next' } }))
      .mockResolvedValueOnce(new Response('verified', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const result = await fetchPinnedPublicWithRedirects(
      'https://jobs.example.test/apply',
      {},
      2,
      (url) => url.hostname === 'jobs.example.test' && url.protocol === 'https:'
    );
    expect(result.url.pathname).toBe('/next');
    expect(await result.response.text()).toBe('verified');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('DNS-pinned public HTTP address policy', () => {
  it.each(['8.8.8.8', '1.1.1.1', '9.9.9.9'])('accepts public IPv4 address %s', (address) => {
    expect(isPublicUnicastAddress(address)).toBe(true);
  });

  it.each([
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.0.2.1',
    '192.31.196.1',
    '192.52.193.1',
    '192.168.1.1',
    '192.175.48.1',
    '198.18.0.1',
    '198.51.100.10',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255'
  ])('rejects non-public IPv4 address %s', (address) => {
    expect(isPublicUnicastAddress(address)).toBe(false);
  });

  it.each(['2606:4700:4700::1111', '2001:4860:4860::8888'])('accepts public IPv6 address %s', (address) => {
    expect(isPublicUnicastAddress(address)).toBe(true);
  });

  it.each([
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    'fc00::1',
    'fd00:ec2::254',
    'fe80::1',
    '2001:db8::1',
    '2001:0000::1',
    '2001:0030::1',
    '2001:0100::1',
    '2002::1',
    '3fff:000f::1',
    'ff02::1'
  ])('rejects non-public IPv6 address %s', (address) => {
    expect(isPublicUnicastAddress(address)).toBe(false);
  });

  it('normalizes alternate numeric IPv4 URL forms before address validation', () => {
    for (const value of ['2130706433', '0x7f000001', '0177.0.0.1', '127.1']) {
      const hostname = new URL('https://' + value).hostname;
      expect(isPublicUnicastAddress(hostname)).toBe(false);
    }
  });
});
