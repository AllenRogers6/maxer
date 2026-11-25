import { lookup as lookupCallback } from 'node:dns';
import { lookup as lookupAll } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';

interface LookupAddress {
  address: string;
  family: number;
}

type Resolver = (hostname: string) => Promise<LookupAddress[]>;

const DNS_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 3000;
const MAX_PINNED_PEER_HOSTS = 512;
const pinnedPeerAddresses = new Map<string, LookupAddress>();
const pendingPeerResolutions = new Map<string, Promise<LookupAddress>>();

function ipv4Parts(address: string): [number, number, number, number] | null {
  if (isIP(address) !== 4) return null;
  const parts = address.split('.').map(Number);
  return parts.length === 4 ? parts as [number, number, number, number] : null;
}

function ipv6Words(address: string): number[] | null {
  if (isIP(address) !== 6 || address.includes('%')) return null;
  let value = address.toLowerCase();
  if (value.includes('.')) {
    const separator = value.lastIndexOf(':');
    const ipv4 = ipv4Parts(value.slice(separator + 1));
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

function isLoopbackAddress(address: string): boolean {
  const ipv4 = ipv4Parts(address);
  if (ipv4) return ipv4[0] === 127;
  const words = ipv6Words(address);
  return Boolean(words && words.slice(0, 7).every((part) => part === 0) && words[7] === 1);
}

function isAllowedIpv4Address(address: string): boolean {
  const parts = ipv4Parts(address);
  if (!parts) return false;
  const [a, b, c, d] = parts;

  if (a === 0 || a === 127 || a === 169 && b === 254 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 192 && b === 0) return false;
  if (a === 192 && b === 2) return false;
  if (a === 192 && b === 31 && c === 196) return false;
  if (a === 192 && b === 52 && c === 193) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 192 && b === 175 && c === 48) return false;
  if (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a === 168 && b === 63 && c === 129 && d === 16) return false;
  return true;
}

function isAllowedIpv6Address(address: string): boolean {
  const words = ipv6Words(address);
  if (!words) return false;
  if (words.every((part) => part === 0)) return false;
  if (words.slice(0, 7).every((part) => part === 0) && words[7] === 1) return false;

  // Reject IPv4-mapped addresses instead of allowing alternate encodings around IPv4 policy.
  if (words.slice(0, 5).every((part) => part === 0) && words[5] === 0xffff) return false;

  const first = words[0]!;
  const second = words[1]!;
  if ((first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00) return false;

  // Unique-local addresses are valid for explicitly configured private cluster networks.
  if ((first & 0xfe00) === 0xfc00) {
    // AWS's IPv6 instance metadata endpoint must never be treated as a peer.
    if (first === 0xfd00 && second === 0x0ec2 &&
        words.slice(2, 7).every((part) => part === 0) && words[7] === 0x0254) return false;
    return true;
  }

  if (first < 0x2000 || first > 0x3fff) return false;
  if (first === 0x2001 && (second < 0x0200 || second === 0x0db8 || second === 0x0020)) return false;
  if (first === 0x2002) return false;
  if (first === 0x3fff && (second & 0xfff0) === 0) return false;
  return true;
}

export function isAllowedClusterPeerAddress(address: string, loopbackOnly = false): boolean {
  if (loopbackOnly) return isLoopbackAddress(address);
  if (isIP(address) === 4) return isAllowedIpv4Address(address);
  if (isIP(address) === 6) return isAllowedIpv6Address(address);
  return false;
}

function normalizedHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

export function createPinnedClusterPeerLookup(pinned: LookupAddress): typeof lookupCallback {
  return (( _hostname: string, options: { all?: boolean } | number, callback: (...args: unknown[]) => void ) => {
    const answer = { address: pinned.address, family: pinned.family };
    if (typeof options === 'object' && options.all) callback(null, [answer]);
    else callback(null, answer.address, answer.family);
  }) as typeof lookupCallback;
}

export async function resolvePinnedClusterPeerAddress(
  hostname: string,
  resolver: Resolver = (host) => lookupAll(host, { all: true, verbatim: true }),
  loopbackOnly = false
): Promise<LookupAddress> {
  const host = normalizedHostname(hostname);
  if (!host || host.length > 253) throw new Error('The cluster peer hostname is invalid.');
  const cacheKey = (loopbackOnly ? 'loopback:' : 'peer:') + host;
  const cached = pinnedPeerAddresses.get(cacheKey);
  if (cached) return cached;
  const pending = pendingPeerResolutions.get(cacheKey);
  if (pending) return pending;

  const task = (async (): Promise<LookupAddress> => {
    const literalFamily = isIP(host);
    let addresses: LookupAddress[];
    if (literalFamily) {
      addresses = [{ address: host, family: literalFamily }];
    } else {
      let timer: NodeJS.Timeout | undefined;
      try {
        addresses = await Promise.race([
          resolver(host),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Cluster peer DNS resolution timed out.')), DNS_TIMEOUT_MS);
            timer.unref?.();
          })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    if (!addresses.length || addresses.some((entry) =>
      !Number.isInteger(entry.family) || entry.family !== isIP(entry.address) ||
      !isAllowedClusterPeerAddress(entry.address, loopbackOnly))) {
      throw new Error('The cluster peer resolved to a prohibited, mixed, or unsupported network address.');
    }

    const pinned = addresses.find((entry) => entry.family === 4) ?? addresses[0]!;
    if (pinnedPeerAddresses.size >= MAX_PINNED_PEER_HOSTS) {
      throw new Error('The cluster peer DNS pin limit has been reached; restart after reviewing configured peers.');
    }
    pinnedPeerAddresses.set(cacheKey, { address: pinned.address, family: pinned.family });
    return pinned;
  })();

  pendingPeerResolutions.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (pendingPeerResolutions.get(cacheKey) === task) pendingPeerResolutions.delete(cacheKey);
  }
}

export async function fetchClusterPeer(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input));
  if (url.username || url.password || url.hash) {
    throw new Error('Cluster peer URLs must not contain credentials or fragments.');
  }

  const hostname = normalizedHostname(url.hostname);
  const loopbackHttp = process.env.NODE_ENV !== 'production' &&
    url.protocol === 'http:' &&
    (hostname === 'localhost' || hostname.endsWith('.localhost') ||
      isLoopbackAddress(hostname));
  if (url.protocol !== 'https:' && !loopbackHttp) {
    throw new Error('Cluster peers require HTTPS; HTTP is permitted only for loopback development peers.');
  }
  const standardPort = url.protocol === 'https:' ? '443' : '80';
  if (url.port && url.port !== standardPort) {
    throw new Error('Cluster peers must use the standard HTTPS or loopback HTTP port.');
  }

  const pinned = await resolvePinnedClusterPeerAddress(hostname, undefined, loopbackHttp);
  const headers = new Headers(init.headers);
  if (headers.has('host') || headers.has('connection') || headers.has('transfer-encoding') ||
      headers.has('content-length') || headers.has('proxy-authorization')) {
    throw new Error('Cluster peer requests contain a prohibited transport header.');
  }
  const requestHeaders: Record<string, string> = {};
  headers.forEach((value, key) => { requestHeaders[key] = value; });
  const method = (init.method ?? 'GET').toUpperCase();
  const body = init.body;
  if (body !== null && body !== undefined &&
      typeof body !== 'string' && !(body instanceof Uint8Array) &&
      !(body instanceof ArrayBuffer) && !(body instanceof URLSearchParams)) {
    throw new Error('Cluster peer requests require a bounded string or byte body.');
  }

  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise<Response>((resolve, reject) => {
    const requestOptions = {
      method,
      headers: requestHeaders,
      lookup: createPinnedClusterPeerLookup(pinned),
      ...(url.protocol === 'https:' && !isIP(hostname) ? { servername: hostname } : {}),
      ...(init.signal ? { signal: init.signal } : {})
    };
    const outgoing = request(url, requestOptions, (incoming) => {
      const responseHeaders = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const item of value) responseHeaders.append(name, item);
        } else {
          responseHeaders.set(name, value);
        }
      }
      const status = incoming.statusCode ?? 502;
      const bodyStream = status === 204 || status === 205 || status === 304
        ? (incoming.resume(), null)
        : Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
      resolve(new Response(bodyStream, {
        status,
        ...(incoming.statusMessage ? { statusText: incoming.statusMessage } : {}),
        headers: responseHeaders
      }));
    });
    outgoing.setTimeout(REQUEST_TIMEOUT_MS, () =>
      outgoing.destroy(new Error('Cluster peer request timed out.')));
    outgoing.once('error', reject);
    if (body instanceof URLSearchParams) outgoing.write(body.toString());
    else if (body instanceof ArrayBuffer) outgoing.write(Buffer.from(body));
    else if (body instanceof Uint8Array) outgoing.write(Buffer.from(body));
    else if (typeof body === 'string') outgoing.write(body);
    outgoing.end();
  });
}

export async function readClusterPeerResponseText(response: Response, maximumBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let totalBytes = 0;
  let result = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      totalBytes += chunk.value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        throw new Error('Cluster peer response exceeded the configured size limit.');
      }
      result += decoder.decode(chunk.value, { stream: true });
    }
    return result + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

export function resetClusterPeerDnsPinsForTests(): void {
  if (process.env.NODE_ENV !== 'test') throw new Error('Cluster peer DNS pins may only be reset in tests.');
  pinnedPeerAddresses.clear();
  pendingPeerResolutions.clear();
}
