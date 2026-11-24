import { describe, expect, it } from 'vitest';
import { isPublicAddress, isPublicHostname } from './public-address.js';

describe('public network address validation', () => {
  it('accepts globally routable IPv4 and IPv6 addresses', async () => {
    expect(isPublicAddress('93.184.216.34')).toBe(true);
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true);
    await expect(isPublicHostname('8.8.8.8')).resolves.toBe(true);
  });

  it('rejects private, loopback, link-local, and reserved addresses', async () => {
    for (const address of [
      '0.0.0.0',
      '10.0.0.1',
      '127.0.0.1',
      '169.254.1.1',
      '172.16.0.1',
      '192.168.1.1',
      '198.51.100.1',
      '203.0.113.1',
      '::1',
      'fc00::1',
      'fe80::1',
      '2001:db8::1'
    ]) {
      expect(isPublicAddress(address)).toBe(false);
    }
    await expect(isPublicHostname('127.0.0.1')).resolves.toBe(false);
  });
});
