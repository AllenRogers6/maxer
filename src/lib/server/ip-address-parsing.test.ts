import { describe, expect, it } from 'vitest';
import { parseIpv4Address, parseIpv6AddressWords } from './ip-address-parsing.js';

describe('shared IP address parsing', () => {
  it('parses only canonical IPv4 address literals', () => {
    expect(parseIpv4Address('192.0.2.25')).toEqual([192, 0, 2, 25]);
    expect(parseIpv4Address('255.255.255.255')).toEqual([255, 255, 255, 255]);
    for (const address of ['example.test', '256.0.0.1', '192.0.2', '2001:db8::1']) {
      expect(parseIpv4Address(address)).toBeNull();
    }
  });

  it('expands compressed and IPv4-embedded IPv6 addresses to eight words', () => {
    expect(parseIpv6AddressWords('2001:db8::1')).toEqual([
      0x2001, 0x0db8, 0, 0, 0, 0, 0, 1
    ]);
    expect(parseIpv6AddressWords('::ffff:192.0.2.1')).toEqual([
      0, 0, 0, 0, 0, 0xffff, 0xc000, 0x0201
    ]);
    expect(parseIpv6AddressWords('2001:db8:0:1:2:3:4:5')).toEqual([
      0x2001, 0x0db8, 0, 1, 2, 3, 4, 5
    ]);
  });

  it('rejects malformed IPv6 values and scoped zone identifiers', () => {
    for (const address of [
      'example.test',
      '2001:db8:::1',
      '2001:db8::1::2',
      'fe80::1%eth0',
      '192.0.2.1'
    ]) {
      expect(parseIpv6AddressWords(address)).toBeNull();
    }
  });
});
