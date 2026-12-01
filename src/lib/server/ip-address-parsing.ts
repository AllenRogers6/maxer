import { isIP } from 'node:net';

type Ipv4AddressParts = [number, number, number, number];

export function parseIpv4Address(address: string): Ipv4AddressParts | null {
  if (isIP(address) !== 4) return null;
  const parts = address.split('.').map(Number);
  const [first, second, third, fourth] = parts;
  if (first === undefined || second === undefined || third === undefined || fourth === undefined) return null;
  return [first, second, third, fourth];
}

export function parseIpv6AddressWords(address: string): number[] | null {
  if (isIP(address) !== 6 || address.includes('%')) return null;
  let value = address.toLowerCase();
  if (value.includes('.')) {
    const separator = value.lastIndexOf(':');
    const ipv4 = parseIpv4Address(value.slice(separator + 1));
    if (!ipv4) return null;
    value = value.slice(0, separator) + ':' +
      ((ipv4[0] << 8) | ipv4[1]).toString(16) + ':' +
      ((ipv4[2] << 8) | ipv4[3]).toString(16);
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').map((part) => Number.parseInt(part, 16)) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').map((part) => Number.parseInt(part, 16)) : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const words = [...left, ...Array(Math.max(0, missing)).fill(0), ...right];
  return words.length === 8 && words.every((part) => Number.isInteger(part) && part >= 0 && part <= 0xffff)
    ? words
    : null;
}
