import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { expect, test } from '@playwright/test';

const apiRoot = resolve(process.cwd(), 'src/routes/api');
const localOrigin = 'http://127.0.0.1:4173';
const resourceId = '00000000-0000-4000-8000-000000000001';

type AccessPolicy = 'owner-session' | 'extension-token' | 'bearer-token' | 'cluster-signature' | 'opaque-url-token';
interface ApiOperation {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS';
  route: string;
  requestPath: string;
  policy: AccessPolicy;
}

const publicAuthOperations = new Map([
  ['GET /api/auth/status', 'Intentionally reports only initialization and current-session state.'],
  ['POST /api/auth/setup', 'First-run owner bootstrap validates password confirmation and rejects repeat setup.'],
  ['POST /api/auth/login', 'Password-authenticated login issues a new owner session.'],
  ['POST /api/auth/logout', 'Logout only revokes the presented session and clears authentication cookies.'],
  ['POST /api/auth/guest', 'Creates a boot-scoped temporary owner workspace only when no permanent account exists.']
]);

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.isFile() && entry.name === '+server.ts' ? [path] : [];
  });
}

function toRequestPath(route: string): string {
  return route.replace(/\[([^\]]+)\]/g, (_match, parameter: string) => {
    if (parameter === 'version') return '1';
    if (parameter === 'code') return '15-1252';
    return resourceId;
  });
}

function classifyAccessPolicy(source: string, operation: string): AccessPolicy | null {
  if (/authenticateBrowserExtension\s*\(/.test(source)) return 'extension-token';
  if (/hasValidBearerToken\s*\(/.test(source)) return 'bearer-token';
  if (/verifyClusterRequest\s*\(/.test(source)) return 'cluster-signature';
  if (/resolveCalendarFeedOwner\s*\(/.test(source)) return 'opaque-url-token';
  if (/locals\.ownerId/.test(source) && /status\s*:\s*401/.test(source)) return 'owner-session';
  if (publicAuthOperations.has(operation)) return null;
  throw new Error(
    'API operation has no recognized access-control policy: ' + operation +
    '. Add an explicit authorization policy or document it in publicAuthOperations.'
  );
}

function discoverProtectedApiOperations(): ApiOperation[] {
  const operations: ApiOperation[] = [];
  const files = walk(apiRoot).toSorted();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const route = '/api/' + relative(apiRoot, file)
      .split(sep)
      .join('/')
      .replace(/\/\+server\.ts$/, '');
    const declarations = [...source.matchAll(
      /export const\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS)\s*:\s*RequestHandler\b/g
    )];

    for (let index = 0; index < declarations.length; index += 1) {
      const declaration = declarations[index]!;
      const method = declaration[1] as ApiOperation['method'];
      const start = declaration.index ?? 0;
      const end = declarations[index + 1]?.index ?? source.length;
      const operation = method + ' ' + route;
      const policy = classifyAccessPolicy(source.slice(start, end), operation);
      if (policy) {
        operations.push({
          method,
          route,
          requestPath: toRequestPath(route),
          policy
        });
      }
    }
  }

  if (files.length === 0) throw new Error('No SvelteKit API route handlers were discovered.');
  return operations;
}

const protectedApiOperations = discoverProtectedApiOperations();
const ownerResourceOperations = protectedApiOperations.filter((operation) =>
  operation.policy === 'owner-session' && /\[[^\]]+\]/.test(operation.route)
);

test.describe('complete unauthenticated API access matrix', () => {
  for (const operation of protectedApiOperations) {
    test(operation.method + ' ' + operation.route + ' enforces ' + operation.policy, async ({ request }) => {
      const response = await request.fetch(operation.requestPath, {
        method: operation.method,
        headers: { origin: localOrigin },
        ...(operation.method === 'GET' || operation.method === 'OPTIONS' || operation.method === 'DELETE'
          ? {}
          : { data: {} })
      });

      switch (operation.policy) {
        case 'owner-session':
        case 'extension-token':
        case 'cluster-signature':
          expect(
            response.status(),
            operation.method + ' ' + operation.route + ' must reject missing credentials'
          ).toBe(401);
          break;
        case 'opaque-url-token':
          expect(
            response.status(),
            operation.method + ' ' + operation.route + ' must hide invalid capability URLs'
          ).toBe(404);
          break;
        case 'bearer-token':
          expect(
            [401, 503],
            operation.method + ' ' + operation.route + ' must reject requests without its import token'
          ).toContain(response.status());
          break;
      }
    });
  }
});

test.describe('authenticated API resource-contract matrix', () => {
  test('every owner-protected resource handler handles missing resources and malformed payloads without server errors', async ({ request }) => {
    test.setTimeout(120_000);
    expect(ownerResourceOperations.length).toBeGreaterThan(40);

    const password = 'maxer-api-resource-contract-password';
    const setup = await request.post('/api/auth/setup', {
      headers: { origin: localOrigin },
      data: { password, confirmPassword: password }
    });
    expect(setup.status(), 'isolated API contract workspace setup').toBe(200);

    try {
      const ownerCheck = await request.get('/api/jobs');
      expect(ownerCheck.status(), 'the setup cookie must authorize owner routes').toBe(200);

      for (const operation of ownerResourceOperations) {
        const response = await request.fetch(operation.requestPath, {
          method: operation.method,
          headers: { origin: localOrigin },
          ...(operation.method === 'GET' || operation.method === 'OPTIONS' || operation.method === 'DELETE'
            ? {}
            : { data: {} })
        });
        expect(
          response.status(),
          operation.method + ' ' + operation.route + ' must handle a missing resource without a server error'
        ).toBeLessThan(500);
        expect(
          response.status(),
          operation.method + ' ' + operation.route + ' must not reject the authenticated owner'
        ).not.toBe(401);
      }
    } finally {
      const authStatus = await request.get('/api/auth/status');
      const state = authStatus.ok()
        ? await authStatus.json() as { initialized: boolean; authenticated: boolean }
        : { initialized: false, authenticated: false };
      if (state.initialized && state.authenticated) {
        const cleanup = await request.post('/api/data/delete', {
          headers: { origin: localOrigin },
          data: { password, confirmation: 'DELETE' }
        });
        expect(cleanup.status(), 'the API contract workspace must be securely removed').toBe(200);
      }
    }
  });
});

test.describe('intentional public authentication endpoints', () => {
  test('auth status exposes only initialization and authentication booleans', async ({ request }) => {
    const response = await request.get('/api/auth/status');
    expect(response.status()).toBe(200);
    const status = await response.json() as { initialized: boolean; authenticated: boolean };
    expect(status.authenticated).toBe(false);
    expect(typeof status.initialized).toBe('boolean');
  });

  test('guest mode creates a temporary workspace and can promote it without losing access', async ({ request }) => {
    const response = await request.post('/api/auth/guest', {
      headers: { origin: localOrigin }
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ ok: true, guest: true });
    const guestCookie = response.headers()['set-cookie'] ?? '';
    expect(guestCookie).toContain('maxer_guest=');
    expect(guestCookie).toContain('maxer_session=');
    expect(guestCookie.toLowerCase()).toContain('httponly');
    expect(guestCookie.toLowerCase()).toContain('samesite=strict');

    const temporaryWorkspace = await request.get('/api/jobs');
    expect(temporaryWorkspace.status(), 'the temporary profile can use normal workspace APIs').toBe(200);

    const password = 'temporary-profile-test-password';
    const promote = await request.post('/api/auth/setup', {
      headers: { origin: localOrigin },
      data: { password, confirmPassword: password }
    });
    expect(promote.status()).toBe(200);
    const permanentCookie = promote.headers()['set-cookie'] ?? '';
    expect(permanentCookie).toContain('maxer_session=');
    expect(permanentCookie).toContain('maxer_guest=;');

    const permanentWorkspace = await request.get('/api/jobs');
    expect(permanentWorkspace.status(), 'password promotion preserves the workspace session').toBe(200);

    const cleanup = await request.post('/api/data/delete', {
      headers: { origin: localOrigin },
      data: { password, confirmation: 'DELETE' }
    });
    expect(cleanup.status(), 'the temporary-profile integration test leaves no workspace behind').toBe(200);
  });
});
