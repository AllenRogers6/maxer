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
  torPort?: number;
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

  const hostname = domainToASCII(match[1] ?? '').toLowerCase().replace(/\.$/, '');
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
    // oxlint-disable-next-line eslint/no-control-regex -- intentional control-character sanitization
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


type SocksLengthResolver = (buffer: Buffer) => number | null;

function readSocksPacket(socket: Socket, expectedLength: SocksLengthResolver): Promise<Buffer> {
  if (socket.destroyed || socket.readableEnded) {
    return Promise.reject(new Error('The local Tor SOCKS connection closed during negotiation.'));
  }
  return new Promise((resolvePromise, rejectPromise) => {
    let response = Buffer.alloc(0);
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
      socket.off('end', onEnd);
    };
    const fail = (error: Error) => {
      cleanup();
      rejectPromise(error);
    };
    const onError = (error: Error) => fail(error);
    const onClose = () => fail(new Error('The local Tor SOCKS connection closed during negotiation.'));
    const onEnd = () => fail(new Error('The local Tor SOCKS connection ended during negotiation.'));
    const onData = (chunk: Buffer) => {
      response = Buffer.concat([response, chunk]);
      if (response.length > 1024) {
        fail(new Error('The local Tor SOCKS response was too large.'));
        return;
      }
      const length = expectedLength(response);
      if (length === null || response.length < length) return;
      if (length < 2 || length > 1024) {
        fail(new Error('The local Tor SOCKS response was malformed.'));
        return;
      }
      const packet = response.subarray(0, length);
      const remainder = response.subarray(length);
      cleanup();
      if (remainder.length) socket.unshift(remainder);
      resolvePromise(packet);
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
    socket.once('end', onEnd);
  });
}

function connectLocalSocket(port: number, sockets?: Set<Socket>): Promise<Socket> {
  return new Promise((resolvePromise, rejectPromise) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    if (sockets) {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
    }
    const timer = setTimeout(() => socket.destroy(new Error('The local Tor SOCKS service did not respond in time.')), PROXY_TIMEOUT_MS);
    socket.setTimeout(PROXY_TIMEOUT_MS, () => socket.destroy(new Error('The local Tor SOCKS service timed out.')));
    const onError = (error: Error) => {
      clearTimeout(timer);
      rejectPromise(error);
    };
    socket.once('error', onError);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.off('error', onError);
      resolvePromise(socket);
    });
  });
}

function validateTorPort(port: number): void {
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('The local Tor SOCKS port must be an integer between 1 and 65535.');
  }
}

export async function probeLocalTorSocks(port: number, hostname?: string): Promise<void> {
  validateTorPort(port);
  let socket: Socket | null = null;
  try {
    socket = await connectLocalSocket(port);
    socket.write(Buffer.from([0x05, 0x01, 0x00]));
    const response = await readSocksPacket(socket, (buffer) => buffer.length >= 2 ? 2 : null);
    if (response[0] !== 0x05 || response[1] !== 0x00) {
      throw new Error('The local SOCKS service does not accept unauthenticated SOCKS5 connections.');
    }
  } finally {
    socket?.destroy();
  }
  if (hostname) await resolveThroughTor(port, hostname, new Set());
}

async function openTorSocksSocket(port: number, sockets: Set<Socket>): Promise<Socket> {
  const socket = await connectLocalSocket(port, sockets);
  try {
    socket.write(Buffer.from([0x05, 0x01, 0x00]));
    const greeting = await readSocksPacket(socket, (buffer) => buffer.length >= 2 ? 2 : null);
    if (greeting[0] !== 0x05 || greeting[1] !== 0x00) {
      throw new Error('The local Tor SOCKS service rejected the no-authentication method.');
    }
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

function readResolvedTorAddress(reply: Buffer): { address: string; family: number } {
  let address: string;
  if (reply[0] !== 0x05 || reply[1] !== 0x00 || reply[2] !== 0x00) {
    throw new Error('Tor could not resolve the employer hostname.');
  }
  if (reply[3] === 0x01 && reply.length >= 10) {
    address = [...reply.subarray(4, 8)].join('.');
  } else if (reply[3] === 0x04 && reply.length >= 22) {
    const groups: string[] = [];
    for (let offset = 4; offset < 20; offset += 2) {
      groups.push(reply.readUInt16BE(offset).toString(16).padStart(4, '0'));
    }
    address = groups.join(':');
  } else {
    throw new Error('Tor returned an unsupported DNS address type.');
  }
  const family = isIP(address);
  if (!family || !isPublicAddress(address)) {
    throw new Error('The employer hostname resolved to a private or non-public address through Tor.');
  }
  return { address, family };
}

async function resolveThroughTor(
  port: number,
  hostname: string,
  sockets: Set<Socket>
): Promise<{ address: string; family: number }> {
  const normalizedHost = domainToASCII(hostname).toLowerCase().replace(/\.$/, '');
  const hostBytes = Buffer.from(normalizedHost, 'ascii');
  if (!normalizedHost || isIP(normalizedHost) || hostBytes.length > 255 ||
      !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(normalizedHost)) {
    throw new Error('The Tor destination hostname is invalid.');
  }
  const socket = await openTorSocksSocket(port, sockets);
  try {
    socket.write(Buffer.concat([
      Buffer.from([0x05, 0xf0, 0x00, 0x03, hostBytes.length]),
      hostBytes,
      Buffer.from([0x00, 0x00])
    ]));
    const reply = await readSocksPacket(socket, (buffer) => {
      if (buffer.length < 5) return null;
      if (buffer[0] !== 0x05 || buffer[1] !== 0x00 || buffer[2] !== 0x00) return 5;
      if (buffer[3] === 0x01) return 10;
      if (buffer[3] === 0x04) return 22;
      if (buffer[3] === 0x03) {
        const domainLength = buffer[4];
        return domainLength === undefined ? null : 7 + domainLength;
      }
      return 5;
    });
    return readResolvedTorAddress(reply);
  } finally {
    socket.destroy();
  }
}

function encodeSocksAddress(address: { address: string; family: number }): Buffer {
  if (address.family === 4) {
    const bytes = address.address.split('.').map(Number);
    return Buffer.from([0x01, ...bytes]);
  }
  const groups = address.address.split(':').map((part) => Number.parseInt(part, 16));
  if (address.family !== 6 || groups.length !== 8 || groups.some((part) => !Number.isInteger(part) || part < 0 || part > 0xffff)) {
    throw new Error('Tor returned an invalid public IP address.');
  }
  const bytes = Buffer.alloc(16);
  groups.forEach((group, index) => bytes.writeUInt16BE(group, index * 2));
  return Buffer.concat([Buffer.from([0x04]), bytes]);
}

async function connectThroughTor(
  port: number,
  hostname: string,
  destinationPort: number,
  sockets: Set<Socket>,
  shouldAbort: () => boolean
): Promise<Socket> {
  validateTorPort(port);
  if (shouldAbort()) throw new Error('The browser connection was cancelled.');
  const resolved = await resolveThroughTor(port, hostname, sockets);
  if (shouldAbort()) throw new Error('The browser connection was cancelled.');
  const socket = await openTorSocksSocket(port, sockets);
  try {
    if (shouldAbort()) throw new Error('The browser connection was cancelled.');
    const address = encodeSocksAddress(resolved);
    socket.write(Buffer.concat([
      Buffer.from([0x05, 0x01, 0x00]),
      address,
      Buffer.from([(destinationPort >> 8) & 0xff, destinationPort & 0xff])
    ]));
    const reply = await readSocksPacket(socket, (buffer) => {
      if (buffer.length < 5) return null;
      if (buffer[0] !== 0x05 || buffer[2] !== 0x00) return 5;
      if (buffer[3] === 0x01) return 10;
      if (buffer[3] === 0x04) return 22;
      if (buffer[3] === 0x03) {
        const domainLength = buffer[4];
        return domainLength === undefined ? null : 7 + domainLength;
      }
      return 5;
    });
    if (reply[0] !== 0x05 || reply[1] !== 0x00 || reply[2] !== 0x00) {
      throw new Error('The Tor SOCKS service could not establish the requested HTTPS connection.');
    }
    const addressType = reply[3];
    if (addressType === undefined || ![0x01, 0x03, 0x04].includes(addressType)) {
      throw new Error('The Tor SOCKS service returned an unsupported address type.');
    }
    socket.setTimeout(0);
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}
async function connectDirect(
  hostname: string,
  sockets: Set<Socket>,
  shouldAbort: () => boolean,
  resolveAll?: (hostname: string) => Promise<LookupAddress[]>
): Promise<Socket> {
  const pinned = await resolvePinnedPublicAddress(hostname, resolveAll);
  if (shouldAbort()) throw new Error('The browser connection was cancelled.');
  return await new Promise((resolvePromise, rejectPromise) => {
    const socket = createConnection({ host: pinned.address, family: pinned.family, port: 443 });
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    let settled = false;
    const onError = (error: Error) => {
      if (!settled) {
        settled = true;
        rejectPromise(error);
      } else {
        socket.destroy();
      }
    };
    socket.on('error', onError);
    socket.setTimeout(PROXY_TIMEOUT_MS, () => socket.destroy(new Error('The employer connection timed out.')));
    socket.once('connect', () => {
      if (shouldAbort()) {
        socket.destroy();
        if (!settled) {
          settled = true;
          rejectPromise(new Error('The browser connection was cancelled.'));
        }
        return;
      }
      socket.setTimeout(0);
      if (!settled) {
        settled = true;
        resolvePromise(socket);
      }
    });
  });
}

export async function createBrowserEgressProxy(options: BrowserEgressProxyOptions): Promise<BrowserEgressProxy> {
  if (options.torPort !== undefined) validateTorPort(options.torPort);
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
      const requestLine = rawHeader.split('\r\n', 1)[0] ?? '';
      if (!requestLine.startsWith('CONNECT ')) {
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
      const [authorizationLine] = authorizationLines;
      const suppliedAuthorization = authorizationLines.length === 1 && authorizationLine
        ? Buffer.from(authorizationLine.slice(authorizationLine.indexOf(':') + 1).trim())
        : Buffer.alloc(0);
      if (suppliedAuthorization.length !== expectedAuthorization.length ||
          !timingSafeEqual(suppliedAuthorization, expectedAuthorization)) {
        respond(client, 407, 'Proxy Authentication Required', 'Proxy-Authenticate: Basic realm="Maxer"\r\n');
        return;
      }

      let allowed = false;
      try { allowed = options.allowHost(parsed.hostname) === true; } catch { allowed = false; }
      if (!allowed) {
        respond(client, 403, 'Forbidden');
        return;
      }

      void (async () => {
        const shouldAbort = () => closed || client.destroyed;
        if (shouldAbort()) return;
        const upstream = options.torPort === undefined
          ? await connectDirect(parsed.hostname, sockets, shouldAbort, options.resolveAll)
          : await connectThroughTor(options.torPort, parsed.hostname, 443, sockets, shouldAbort);
        if (shouldAbort()) {
          upstream.destroy();
          return;
        }
        upstream.setTimeout(0);
        upstream.on('error', () => {
          client.destroy();
          upstream.destroy();
        });
        client.setTimeout(0);
        client.once('close', () => upstream.destroy());
        upstream.once('close', () => client.destroy());
        client.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: Maxer\r\n\r\n');
        if (remainder.length) upstream.write(remainder);
        client.pipe(upstream);
        upstream.pipe(client);
        client.resume();
      })().catch(() => respond(client, options.torPort === undefined ? 403 : 502, options.torPort === undefined ? 'Forbidden' : 'Bad Gateway'));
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
