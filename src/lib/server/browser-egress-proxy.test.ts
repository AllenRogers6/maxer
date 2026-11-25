import { createConnection } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createBrowserEgressProxy, resolvePinnedPublicAddress } from './browser-egress-proxy.js';

const proxies: Array<{ close(): Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(proxies.splice(0).map((proxy) => proxy.close()));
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
