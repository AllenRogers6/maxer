import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isAllowedClusterPeerAddress,
  resetClusterPeerDnsPinsForTests,
  resolvePinnedClusterPeerAddress
} from './cluster-peer-fetch.js';

describe('cluster peer network pinning', () => {
  afterEach(() => resetClusterPeerDnsPinsForTests());

  it('allows public addresses and explicitly configured private cluster networks', () => {
    for (const address of ['1.1.1.1', '10.20.30.40', '172.20.1.5', '192.168.10.8', 'fd12:3456:789a::1']) {
      expect(isAllowedClusterPeerAddress(address)).toBe(true);
    }
  });

  it('rejects loopback, link-local, metadata, multicast, and reserved destinations', () => {
    for (const address of [
      '0.0.0.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '224.0.0.1',
      '192.0.2.1', '198.18.0.1', '198.51.100.2', '203.0.113.1', '168.63.129.16',
      '::', '::1', 'fe80::1', 'ff02::1', '2001:db8::1', '::ffff:127.0.0.1',
      'fd00:ec2::254', '2002::1', '3fff::1'
    ]) {
      expect(isAllowedClusterPeerAddress(address)).toBe(false);
    }
  });

  it('permits loopback only for the explicit development transport', () => {
    expect(isAllowedClusterPeerAddress('127.0.0.1', true)).toBe(true);
    expect(isAllowedClusterPeerAddress('::1', true)).toBe(true);
    expect(isAllowedClusterPeerAddress('10.0.0.1', true)).toBe(false);
    expect(isAllowedClusterPeerAddress('1.1.1.1', true)).toBe(false);
  });

  it('rejects a DNS answer set containing any prohibited address', async () => {
    await expect(resolvePinnedClusterPeerAddress('mixed-peer.example', async () => [
      { address: '10.0.0.5', family: 4 },
      { address: '127.0.0.1', family: 4 }
    ])).rejects.toThrow(/prohibited/);
  });

  it('pins the first validated DNS answer for the process lifetime', async () => {
    const resolver = vi.fn<() => Promise<Array<{ address: string; family: number }>>>(
      async () => [{ address: '93.184.216.34', family: 4 }]
    );
    const first = await resolvePinnedClusterPeerAddress('stable-peer.example', resolver);
    const reboundResolver = vi.fn<() => Promise<Array<{ address: string; family: number }>>>(
      async () => [{ address: '127.0.0.1', family: 4 }]
    );
    const second = await resolvePinnedClusterPeerAddress('stable-peer.example', reboundResolver);
    expect(second).toEqual(first);
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(reboundResolver).not.toHaveBeenCalled();
  });

  it('coalesces simultaneous first-time DNS resolutions for one hostname', async () => {
    let release: ((value: Array<{ address: string; family: number }>) => void) | undefined;
    const resolver = vi.fn<() => Promise<Array<{ address: string; family: number }>>>(() => new Promise<Array<{ address: string; family: number }>>((resolve) => {
      release = resolve;
    }));
    const first = resolvePinnedClusterPeerAddress('concurrent-peer.example', resolver);
    const second = resolvePinnedClusterPeerAddress('concurrent-peer.example', resolver);
    release?.([{ address: '10.1.2.3', family: 4 }]);
    expect(await first).toEqual(await second);
    expect(resolver).toHaveBeenCalledTimes(1);
  });
});
