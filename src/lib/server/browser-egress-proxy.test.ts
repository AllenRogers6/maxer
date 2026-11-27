import assert from 'node:assert/strict';
import { createConnection, createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createBrowserEgressProxy, probeLocalTorSocks, resolvePinnedPublicAddress } from './browser-egress-proxy.js';

const proxies: Array<{ close(): Promise<void> }> = [];
const localServers: Server[] = [];

afterEach(async () => {
  await Promise.all(proxies.splice(0).map((proxy) => proxy.close()));
  await Promise.all(localServers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

async function requestProxy(proxy: { server: string }, request: string): Promise<string> {
  const target = new URL(proxy.server);
  const socket = createConnection({ host: target.hostname, port: Number(target.port) });
  return new Promise((resolve, reject) => {
    let response = '';
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error('Browser egress proxy did not respond.'));
    }, 3000);
    socket.on('data', (chunk) => {
      response += chunk.toString('latin1');
      if (response.includes('\r\n\r\n')) {
        clearTimeout(timeout);
        socket.destroy();
        resolve(response);
      }
    });
    socket.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    socket.once('connect', () => socket.write(request));
  });
}

function authorization(proxy: { username: string; password: string }): string {
  return 'Basic ' + Buffer.from(proxy.username + ':' + proxy.password).toString('base64');
}

describe('browser egress proxy', () => {
  it('pins a public DNS answer and prefers IPv4 when both families are available', async () => {
    const pinned = await resolvePinnedPublicAddress('jobs.example', async () => [
      { address: '2606:4700:4700::1111', family: 6 },
      { address: '1.1.1.1', family: 4 }
    ]);
    expect(pinned).toEqual({ address: '1.1.1.1', family: 4 });
  });

  it('rejects DNS answers containing any private or reserved address', async () => {
    await expect(resolvePinnedPublicAddress('jobs.example', async () => [
      { address: '1.1.1.1', family: 4 },
      { address: '127.0.0.1', family: 4 }
    ])).rejects.toThrow('private or non-public');
  });

  it('requires proxy authentication and advertises the Basic challenge', async () => {
    const proxy = await createBrowserEgressProxy({
      allowHost: () => true,
      resolveAll: async () => [{ address: '127.0.0.1', family: 4 }]
    });
    proxies.push(proxy);
    const result = await requestProxy(proxy,
      'CONNECT jobs.example:443 HTTP/1.1\r\nHost: jobs.example:443\r\n\r\n');
    expect(result).toContain('407 Proxy Authentication Required');
    expect(result).toContain('Proxy-Authenticate: Basic realm="Maxer"');
  });

  it('rejects private DNS results before opening an upstream connection', async () => {
    const proxy = await createBrowserEgressProxy({
      allowHost: () => true,
      resolveAll: async () => [{ address: '10.0.0.8', family: 4 }]
    });
    proxies.push(proxy);
    const result = await requestProxy(proxy,
      'CONNECT jobs.example:443 HTTP/1.1\r\nHost: jobs.example:443\r\nProxy-Authorization: ' +
      authorization(proxy) + '\r\n\r\n');
    expect(result).toContain('403 Forbidden');
  });

  it('enforces the employer-host allowlist before DNS resolution', async () => {
    let resolved = false;
    const proxy = await createBrowserEgressProxy({
      allowHost: () => false,
      resolveAll: async () => {
        resolved = true;
        return [{ address: '1.1.1.1', family: 4 }];
      }
    });
    proxies.push(proxy);
    const result = await requestProxy(proxy,
      'CONNECT unapproved.example:443 HTTP/1.1\r\nHost: unapproved.example:443\r\nProxy-Authorization: ' +
      authorization(proxy) + '\r\n\r\n');
    expect(result).toContain('403 Forbidden');
    expect(resolved).toBe(false);
  });


  it('uses Tor remote DNS, validates the returned public IP, and tunnels to the pinned address', async () => {
    let resolvedHost = '';
    let connectedAddress = '';
    let connectedPort = 0;
    let dnsResolvedLocally = false;
    const tor = createServer((socket) => {
      let stage = 0;
      let buffer = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
        if (stage === 0 && buffer.length >= 3) {
          assert.deepEqual([...buffer.subarray(0, 3)], [5, 1, 0]);
          buffer = buffer.subarray(3);
          stage = 1;
          socket.write(Buffer.from([5, 0]));
        }
        if (stage !== 1 || buffer.length < 5) return;
        const addressType = buffer[3]!;
        const requestLength = addressType === 0x03 ? 7 + buffer[4]! : addressType === 0x01 ? 10 : 22;
        if (buffer.length < requestLength) return;
        const request = buffer.subarray(0, requestLength);
        buffer = buffer.subarray(requestLength);
        if (request[1] === 0xf0) {
          assert.equal(addressType, 0x03);
          resolvedHost = request.subarray(5, 5 + request[4]!).toString('ascii');
          socket.write(Buffer.from([5, 0, 0, 1, 1, 1, 1, 1, 0, 0]));
          socket.end();
          stage = 2;
          return;
        }
        assert.equal(request[1], 0x01);
        expect(addressType).toBe(0x01);
        connectedAddress = [...request.subarray(4, 8)].join('.');
        connectedPort = request.readUInt16BE(8);
        socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
        stage = 2;
      });
    });
    localServers.push(tor);
    await new Promise<void>((resolve) => tor.listen(0, '127.0.0.1', resolve));
    const address = tor.address();
    if (!address || typeof address === 'string') throw new Error('Tor test listener failed to bind.');

    const proxy = await createBrowserEgressProxy({
      allowHost: (hostname) => hostname === 'jobs.example',
      torPort: address.port,
      resolveAll: async () => {
        dnsResolvedLocally = true;
        throw new Error('Tor mode must not perform local DNS resolution.');
      }
    });
    proxies.push(proxy);
    const result = await requestProxy(proxy,
      'CONNECT jobs.example:443 HTTP/1.1\r\nHost: jobs.example:443\r\nProxy-Authorization: ' +
      authorization(proxy) + '\r\n\r\n');

    expect(result).toContain('200 Connection Established');
    expect(resolvedHost).toBe('jobs.example');
    expect(connectedAddress).toBe('1.1.1.1');
    expect(connectedPort).toBe(443);
    expect(dnsResolvedLocally).toBe(false);
  });

  it('rejects non-public addresses returned by Tor before opening the HTTPS tunnel', async () => {
    let connected = false;
    const tor = createServer((socket) => {
      let stage = 0;
      let buffer = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
        if (stage === 0 && buffer.length >= 3) {
          buffer = buffer.subarray(3);
          stage = 1;
          socket.write(Buffer.from([5, 0]));
          return;
        }
        if (stage === 1 && buffer.length >= 5) {
          assert.equal(buffer[1], 0xf0);
          socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
          stage = 2;
        } else if (stage === 2 && buffer.length >= 4) {
          connected = true;
        }
      });
    });
    localServers.push(tor);
    await new Promise<void>((resolve) => tor.listen(0, '127.0.0.1', resolve));
    const address = tor.address();
    if (!address || typeof address === 'string') throw new Error('Tor test listener failed to bind.');
    const proxy = await createBrowserEgressProxy({ allowHost: () => true, torPort: address.port });
    proxies.push(proxy);
    const result = await requestProxy(proxy,
      'CONNECT jobs.example:443 HTTP/1.1\r\nHost: jobs.example:443\r\nProxy-Authorization: ' +
      authorization(proxy) + '\r\n\r\n');
    expect(result).toContain('502 Bad Gateway');
    expect(connected).toBe(false);
  });

  it('cancels an in-flight Tor DNS request when the browser egress proxy closes', async () => {
    let connectionCount = 0;
    let resolveReceived: (() => void) | undefined;
    const resolveRequestReceived = new Promise<void>((resolve) => { resolveReceived = resolve; });
    const tor = createServer((socket) => {
      connectionCount++;
      let stage = 0;
      let buffer = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
        if (stage === 0 && buffer.length >= 3) {
          buffer = buffer.subarray(3);
          stage = 1;
          socket.write(Buffer.from([5, 0]));
          return;
        }
        if (stage === 1 && buffer.length >= 5 && buffer[1] === 0xf0) {
          resolveReceived?.();
          stage = 2;
        }
      });
    });
    localServers.push(tor);
    await new Promise<void>((resolve) => tor.listen(0, '127.0.0.1', resolve));
    const address = tor.address();
    if (!address || typeof address === 'string') throw new Error('Tor test listener failed to bind.');

    const proxy = await createBrowserEgressProxy({ allowHost: () => true, torPort: address.port });
    proxies.push(proxy);
    const target = new URL(proxy.server);
    const client = createConnection({ host: target.hostname, port: Number(target.port) });
    const response = new Promise<string>((resolve, reject) => {
      let value = '';
      let ended = false;
      client.on('data', (chunk) => { value += chunk.toString('latin1'); });
      client.once('end', () => {
        ended = true;
        resolve(value);
      });
      client.once('close', () => {
        if (!ended) reject(new Error('The browser egress proxy closed the cancelled request.'));
      });
      client.once('error', reject);
    });
    await new Promise<void>((resolve, reject) => {
      client.once('error', reject);
      client.once('connect', () => {
        client.off('error', reject);
        client.write(
          'CONNECT jobs.example:443 HTTP/1.1\r\nHost: jobs.example:443\r\nProxy-Authorization: ' +
          authorization(proxy) + '\r\n\r\n'
        );
        resolve();
      });
    });
    await resolveRequestReceived;
    await proxy.close();
    await expect(response).resolves.not.toContain('200 Connection Established');
    expect(connectionCount).toBe(1);
    client.destroy();
  });

  it('probes only the configured loopback SOCKS5 listener', async () => {
    const tor = createServer((socket) => {
      socket.once('data', (chunk) => {
        const buffer = Buffer.from(chunk);
        expect([...buffer.subarray(0, 3)]).toEqual([5, 1, 0]);
        socket.write(Buffer.from([5, 0]));
      });
    });
    localServers.push(tor);
    await new Promise<void>((resolve) => tor.listen(0, '127.0.0.1', resolve));
    const address = tor.address();
    if (!address || typeof address === 'string') throw new Error('Tor test listener failed to bind.');
    await expect(probeLocalTorSocks(address.port)).resolves.toBeUndefined();
  });

  it('does not allow Tor routing to bypass the local employer host allowlist', async () => {
    let torContacted = false;
    const tor = createServer(() => {
      torContacted = true;
    });
    localServers.push(tor);
    await new Promise<void>((resolve) => tor.listen(0, '127.0.0.1', resolve));
    const address = tor.address();
    if (!address || typeof address === 'string') throw new Error('Tor test listener failed to bind.');
    let resolved = false;
    const proxy = await createBrowserEgressProxy({
      allowHost: () => false,
      torPort: address.port,
      resolveAll: async () => {
        resolved = true;
        return [{ address: '1.1.1.1', family: 4 }];
      }
    });
    proxies.push(proxy);
    const result = await requestProxy(proxy,
      'CONNECT blocked.example:443 HTTP/1.1\r\nHost: blocked.example:443\r\nProxy-Authorization: ' +
      authorization(proxy) + '\r\n\r\n');
    expect(result).toContain('403 Forbidden');
    expect(resolved).toBe(false);
    expect(torContacted).toBe(false);
  });

  it('accepts only CONNECT requests', async () => {
    const proxy = await createBrowserEgressProxy({ allowHost: () => true });
    proxies.push(proxy);
    const result = await requestProxy(proxy,
      'GET https://jobs.example/ HTTP/1.1\r\nHost: jobs.example\r\n\r\n');
    expect(result).toContain('405 Method Not Allowed');
  });

  it('rejects malformed authorities, duplicate headers, and non-443 ports', async () => {
    const proxy = await createBrowserEgressProxy({ allowHost: () => true });
    proxies.push(proxy);
    const invalid = [
      'CONNECT 127.0.0.1:443 HTTP/1.1\r\nHost: 127.0.0.1:443\r\n\r\n',
      'CONNECT jobs.example:8443 HTTP/1.1\r\nHost: jobs.example:8443\r\n\r\n',
      'CONNECT jobs.example:443 HTTP/1.1\r\nHost: jobs.example:443\r\nHost: jobs.example\r\n\r\n'
    ];
    for (const request of invalid) {
      expect(await requestProxy(proxy, request)).toContain('400 Bad Request');
    }
  });
});
