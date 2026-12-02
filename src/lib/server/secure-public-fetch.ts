// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { lookup as lookupCallback } from 'node:dns';
import { lookup as lookupAll } from 'node:dns/promises';
import { isIP } from 'node:net';
import { parseIpv4Address, parseIpv6AddressWords } from './ip-address-parsing.js';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';

const originalFetch = globalThis.fetch;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function isPublicUnicastAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const parts = parseIpv4Address(address);
    if (!parts) return false;
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 0 || b === 168)) return false;
    if (a === 192 && b === 31 && c === 196) return false;
    if (a === 192 && b === 52 && c === 193) return false;
    if (a === 192 && b === 175 && c === 48) return false;
    if (a === 192 && b === 88 && c === 99) return false;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    if (a === 255) return false;
    return true;
  }
  if (family !== 6) return false;
  const words = parseIpv6AddressWords(address);
  if (!words) return false;
  const [a, b, c] = words;
  if (a === undefined || b === undefined || c === undefined || a < 0x2000 || a > 0x3fff) return false;
  if (words.slice(0, 6).every((part) => part === 0)) return false;
  if (a === 0x2001 && (b < 0x0200 || b === 0x0db8)) return false;
  if (a === 0x2002) return false;
  if (a === 0x3fff && (b & 0xfff0) === 0) return false;
  return true;
}

function normalizeHostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
}

async function resolvePublicAddress(hostname: string): Promise<{ address: string; family: number }> {
  const literalFamily = isIP(hostname);
  const addresses = literalFamily
    ? [{ address: hostname, family: literalFamily }]
    : await lookupAll(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((item) => !isPublicUnicastAddress(item.address))) {
    throw new Error('The destination resolves to a non-public or unsupported network address.');
  }
  const [address] = addresses;
  if (!address) throw new Error('The destination did not resolve to a public network address.');
  return { address: address.address, family: address.family };
}

export async function fetchPinnedPublic(input: string | URL, init: RequestInit = {}): Promise<Response> {
  if (process.env.NODE_ENV === 'test' && globalThis.fetch !== originalFetch) {
    return globalThis.fetch(input, init);
  }
  const url = new URL(String(input));
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
    throw new Error('Only public HTTPS destinations on the standard port are permitted.');
  }
  const hostname = normalizeHostname(url);
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') || hostname.endsWith('.internal') || hostname.endsWith('.lan')) {
    throw new Error('Local and internal network destinations are not permitted.');
  }
  const pinned = await resolvePublicAddress(hostname);
  const headers = new Headers(init.headers);
  const requestHeaders: Record<string, string> = {};
  headers.forEach((value, key) => { requestHeaders[key] = value; });
  const method = (init.method ?? 'GET').toUpperCase();
  const body = init.body;
  if (body !== null && body !== undefined &&
      typeof body !== 'string' && !(body instanceof Uint8Array) &&
      !(body instanceof ArrayBuffer) && !(body instanceof URLSearchParams)) {
    throw new Error('The public HTTP transport only accepts string or byte request bodies.');
  }
  const lookup = ((
    _host: string,
    options: { all?: boolean } | number,
    callback: (...args: unknown[]) => void
  ) => {
    if (typeof options === 'object' && options.all) {
      callback(null, [{ address: pinned.address, family: pinned.family }]);
    } else {
      callback(null, pinned.address, pinned.family);
    }
  }) as typeof lookupCallback;

  return new Promise<Response>((resolve, reject) => {
    const request = httpsRequest(url, {
      method,
      headers: requestHeaders,
      servername: isIP(hostname) ? undefined : hostname,
      lookup,
      ...(init.signal ? { signal: init.signal } : {})
    }, (response) => {
      const responseHeaders = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const item of value) responseHeaders.append(name, item);
        } else {
          responseHeaders.set(name, value);
        }
      }
      const status = response.statusCode ?? 502;
      const stream = status === 204 || status === 205 || status === 304
        ? (response.resume(), null)
        : Readable.toWeb(response) as ReadableStream<Uint8Array>;
      resolve(new Response(stream, { status, ...(response.statusMessage ? { statusText: response.statusMessage } : {}), headers: responseHeaders }));
    });
    request.once('error', reject);
    if (body instanceof URLSearchParams) request.write(body.toString());
    else if (body instanceof ArrayBuffer) request.write(Buffer.from(body));
    else if (body instanceof Uint8Array) request.write(Buffer.from(body));
    else if (typeof body === 'string') request.write(body);
    request.end();
  });
}

export async function fetchPinnedPublicWithRedirects(
  input: string | URL,
  init: RequestInit = {},
  maximumRedirects = 5,
  allowUrl: (url: URL) => boolean = () => true
): Promise<{ response: Response; url: URL }> {
  let url = new URL(String(input));
  for (let redirect = 0; redirect <= maximumRedirects; redirect += 1) {
    if (!allowUrl(url)) throw new Error('The download redirected to an untrusted host.');
    const response = await fetchPinnedPublic(url, init);
    if (!REDIRECT_STATUSES.has(response.status)) return { response, url };
    const location = response.headers.get('location');
    await response.body?.cancel().catch(() => undefined);
    if (!location || redirect === maximumRedirects) throw new Error('The download exceeded the redirect limit.');
    url = new URL(location, url);
  }
  throw new Error('The download exceeded the redirect limit.');
}
