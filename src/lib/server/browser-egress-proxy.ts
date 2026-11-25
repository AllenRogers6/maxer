import { randomBytes, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { createConnection, createServer, isIP, type Server, type Socket } from 'node:net';
import { domainToASCII } from 'node:url';
import { isPublicAddress } from './public-address.js';

type LookupAddress = { address: string; family: number };

const MAX_PROXY_HEADER_BYTES = 8192;
const MAX_PROXY_CONNECTIONS = 64;
const PROXY_TIMEOUT_MS = 10_000;
const DNS_TIMEOUT_MS = 5000;

export interface BrowserEgressProxy {
  server: string;
  username: string;
  password: string;
  close(): Promise<void>;
}

interface BrowserEgressProxyOptions {
  allowHost(hostname: string): boolean;
  resolveAll?: (hostname: string) => Promise<LookupAddress[]>;
}

interface ConnectRequest {
  hostname: string;
}

function respond(socket: Socket, status: number, reason: string, extraHeaders = ''): void {
  if (!socket.destroyed) {
    socket.end('HTTP/1.1 ' + status + ' ' + reason + '\r\n' + extraHeaders +
      'Connection: close\r\nContent-Length: 0\r\n\r\n');
  }
}

function parseConnectRequest(header: Buffer): ConnectRequest | null {
  const lines = header.toString('latin1').split('\r\n');
  const match = /^CONNECT ([a-z0-9.-]+):443 HTTP\/1\.[01]$/i.exec(lines[0] ?? '');
  if (!match) return null;

  const hostname = domainToASCII(match[1]!).toLowerCase().replace(/\.$/, '');
  if (!hostname || hostname.length > 253 || isIP(hostname) ||
      !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(hostname)) {
    return null;
  }

  const headers = new Map<string, string>();
  for (const line of lines.slice(1)) {
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) return null;
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (!/^[a-z0-9-]{1,80}$/.test(name) || headers.has(name) || /[\x00-\x08\x0a-\x1f\x7f]/.test(value)) return null;
    headers.set(name, value);
  }

  const hostHeader = (headers.get('host') ?? '').toLowerCase();
  if (hostHeader !== hostname + ':443' && hostHeader !== hostname) return null;
  if (headers.has('content-length') || headers.has('transfer-encoding') || headers.has('expect')) return null;

  return { hostname };
}

export async function resolvePinnedPublicAddress(
  hostname: string,
  resolveAll: (hostname: string) => Promise<LookupAddress[]> = (host) => lookup(host, { all: true, verbatim: true })
): Promise<LookupAddress> {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253 || isIP(host)) throw new Error('The browser destination hostname is invalid.');

  let timer: NodeJS.Timeout | undefined;
  let addresses: LookupAddress[];
  try {
    addresses = await Promise.race([
      resolveAll(host),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Browser DNS resolution timed out.')), DNS_TIMEOUT_MS);
        timer.unref?.();
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw new Error('The browser destination resolved to a private or non-public address.');
  }
  const pinned = addresses.find((entry) => entry.family === 4) ?? addresses.find((entry) => entry.family === 6);
  if (!pinned) throw new Error('The browser destination did not resolve to a supported IP address.');
  return pinned;
}

export async function createBrowserEgressProxy(options: BrowserEgressProxyOptions): Promise<BrowserEgressProxy> {
  const username = 'maxer';
  const password = randomBytes(32).toString('hex');
  const expectedAuthorization = Buffer.from('Basic ' + Buffer.from(username + ':' + password).toString('base64'));
  const sockets = new Set<Socket>();
  let activeConnections = 0;
  let closed = false;

  const server: Server = createServer((client) => {
    sockets.add(client);
    client.once('close', () => sockets.delete(client));
    client.on('error', () => client.destroy());
    if (closed || activeConnections >= MAX_PROXY_CONNECTIONS) {
      respond(client, 503, 'Service Unavailable');
      return;
    }

    activeConnections += 1;
    client.once('close', () => { activeConnections = Math.max(0, activeConnections - 1); });
    client.setTimeout(PROXY_TIMEOUT_MS, () => client.destroy());

    let buffer = Buffer.alloc(0);
    const onHeader = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > MAX_PROXY_HEADER_BYTES) {
        client.off('data', onHeader);
        respond(client, 431, 'Request Header Fields Too Large');
        return;
      }

      const boundary = buffer.indexOf('\r\n\r\n');
      if (boundary < 0) return;
      client.pause();
      client.off('data', onHeader);

      const header = buffer.subarray(0, boundary);
      const remainder = buffer.subarray(boundary + 4);
      const rawHeader = header.toString('latin1');
      if (!/^CONNECT /.test(rawHeader.split('\r\n', 1)[0] ?? '')) {
        respond(client, 405, 'Method Not Allowed');
        return;
      }

      const parsed = parseConnectRequest(Buffer.concat([header, Buffer.from('\r\n')]));
      if (!parsed) {
        respond(client, 400, 'Bad Request');
        return;
      }

      const authorizationLines = rawHeader.split('\r\n').slice(1)
        .filter((line) => /^proxy-authorization\s*:/i.test(line));
      const suppliedAuthorization = authorizationLines.length === 1
        ? Buffer.from(authorizationLines[0]!.slice(authorizationLines[0]!.indexOf(':') + 1).trim())
        : Buffer.alloc(0);
      if (suppliedAuthorization.length !== expectedAuthorization.length ||
          !timingSafeEqual(suppliedAuthorization, expectedAuthorization)) {
        respond(client, 407, 'Proxy Authentication Required', 'Proxy-Authenticate: Basic realm=\"Maxer\"\r\n');
        return;
      }

      let allowed = false;
      try { allowed = options.allowHost(parsed.hostname) === true; } catch { allowed = false; }
      if (!allowed) {
        respond(client, 403, 'Forbidden');
        return;
      }

      void resolvePinnedPublicAddress(parsed.hostname, options.resolveAll).then((pinned) => {
        if (closed || client.destroyed) return;
        const upstream = createConnection({ host: pinned.address, family: pinned.family, port: 443 });
        sockets.add(upstream);
        upstream.once('close', () => sockets.delete(upstream));
        let established = false;
        upstream.setTimeout(PROXY_TIMEOUT_MS, () => upstream.destroy());
        upstream.on('error', () => {
          if (!established) respond(client, 502, 'Bad Gateway');
          else client.destroy();
          upstream.destroy();
        });
        upstream.once('connect', () => {
          if (closed || client.destroyed) {
            upstream.destroy();
            return;
          }
          established = true;
          client.setTimeout(0);
          upstream.setTimeout(0);
          client.once('close', () => upstream.destroy());
          upstream.once('close', () => client.destroy());
          client.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: Maxer\r\n\r\n');
          if (remainder.length) upstream.write(remainder);
          client.pipe(upstream);
          upstream.pipe(client);
          client.resume();
        });
      }).catch(() => respond(client, 403, 'Forbidden'));
    };

    client.on('data', onHeader);
  });

  server.maxConnections = MAX_PROXY_CONNECTIONS;
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      resolve();
    });
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('The browser egress proxy failed to bind to loopback.');
  }

  return {
    server: 'http://127.0.0.1:' + address.port,
    username,
    password,
    close: async () => {
      if (closed) return;
      closed = true;
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
}
