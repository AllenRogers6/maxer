import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

function cidrMatch(value: bigint, base: bigint, prefix: number, bits: number): boolean {
  const shift = BigInt(bits - prefix);
  return (value >> shift) === (base >> shift);
}

function ipv4Number(address: string): bigint | null {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return parts.reduce((value, part) => (value << 8n) | BigInt(part), 0n);
}

function ipv6Number(address: string): bigint | null {
  let value = address.toLowerCase().split('%')[0] ?? '';
  if (value.includes('.')) {
    const separator = value.lastIndexOf(':');
    if (separator < 0) return null;
    const ipv4 = ipv4Number(value.slice(separator + 1));
    if (ipv4 === null) return null;
    value = value.slice(0, separator + 1) + (Number((ipv4 >> 16n) & 0xffffn).toString(16)) + ':' + Number(ipv4 & 0xffffn).toString(16);
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const leftPart = halves[0] ?? '';
  const left = leftPart ? leftPart.split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const zeros = halves.length === 2 ? 8 - left.length - right.length : 0;
  if (zeros < 0 || halves.length === 1 && left.length !== 8) return null;
  const groups = halves.length === 2 ? [...left, ...Array(zeros).fill('0'), ...right] : left;
  if (groups.length !== 8 || groups.some((part) => !/^[\da-f]{1,4}$/i.test(part))) return null;
  return groups.reduce((result, part) => (result << 16n) | BigInt(parseInt(part, 16)), 0n);
}

function requireIpv6CidrBase(address: string): bigint {
  const value = ipv6Number(address);
  if (value === null) throw new Error('The built-in IPv6 address policy contains an invalid CIDR base.');
  return value;
}

const BLOCKED_IPV4_CIDRS: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['192.175.48.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4]
];
const BLOCKED_IPV6_CIDRS: Array<[bigint, number]> = [
  [requireIpv6CidrBase('2001::'), 23],
  [requireIpv6CidrBase('2001:db8::'), 32],
  [requireIpv6CidrBase('2002::'), 16],
  [requireIpv6CidrBase('3fff::'), 20]
];

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const value = ipv4Number(address);
    return value !== null && !BLOCKED_IPV4_CIDRS.some(([base, prefix]) => {
      const baseValue = ipv4Number(base);
      return baseValue === null || cidrMatch(value, baseValue, prefix, 32);
    });
  }
  if (version !== 6) return false;
  const value = ipv6Number(address);
  if (value === null) return false;
  if ((value >> 125n) !== 1n) return false;
  return !BLOCKED_IPV6_CIDRS.some(([base, prefix]) => cidrMatch(value, base, prefix, 128));
}


export async function isPublicHostname(hostname: string): Promise<boolean> {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253 || /[^a-z0-9.:-]/.test(host)) return false;
  if (isIP(host)) return isPublicAddress(host);
  let timer: NodeJS.Timeout | undefined;
  try {
    const addresses = await Promise.race([
      lookup(host, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('DNS lookup timed out.')), 5000);
      })
    ]);
    return addresses.length > 0 && addresses.every((item) => isPublicAddress(item.address));
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
