import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { assertSourceCapabilities } from '#lib/server/source-access.js';
import { POST as createSource } from './+server.js';
import { GET as getPolicy, PUT as putPolicy } from './[id]/policy/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
let sourceSequence = 0;

function event(method: string, path: string, ownerId: number | null, id = '', body?: unknown): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    locals: { ownerId },
    params: { id },
    url,
    request: new Request(url, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

async function createPublicPageSource(): Promise<string> {
  const identifier = 'https://careers.policy-fixture.example.com/policy-test-' + (++sourceSequence);
  const response = await createSource(event('POST', '/api/sources', 1, '', {
    kind: 'public_page',
    displayName: 'Policy test ' + sourceSequence,
    identifier
  }));
  if (response.status !== 201) {
    throw new Error('Expected source creation to return HTTP 201; received ' + response.status + ': ' + await response.text());
  }
  const row = getDatabase().sqlite.prepare(
    'SELECT id FROM source_configurations WHERE kind=? AND identifier=?'
  ).get('public_page', identifier) as { id: string } | undefined;
  expect(row?.id).toBeTruthy();
  return row!.id;
}

function restrictedPolicy(policy: Record<string, unknown>) {
  const capabilities = (policy.capabilities as Array<Record<string, unknown>>).map((item) => ({
    capability: item.capability,
    allowed: false,
    usesDefault: false,
    permissionBasis: null,
    evidenceUrl: null
  }));
  return {
    status: 'restricted',
    evidenceUrl: null,
    termsUrl: null,
    attributionText: null,
    retentionDays: 30,
    requestsPerMinute: 20,
    maxPages: 5,
    reviewNotes: 'Restricted until written access is reviewed.',
    approvalExpiresAt: null,
    capabilities
  };
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-source-policy-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('source access policy API', () => {
  it('requires an owner session and does not disclose unknown policies', async () => {
    const id = await createPublicPageSource();
    expect((await getPolicy(event('GET', '/api/sources/' + id + '/policy', null, id))).status).toBe(401);
    expect((await putPolicy(event('PUT', '/api/sources/' + id + '/policy', null, id, {}))).status).toBe(401);
    expect((await getPolicy(event('GET', '/api/sources/00000000-0000-4000-8000-000000000099/policy', 1,
      '00000000-0000-4000-8000-000000000099'))).status).toBe(404);
  });

  it('initializes a least-privilege policy and persists explicit restrictions', async () => {
    const id = await createPublicPageSource();
    const initial = await getPolicy(event('GET', '/api/sources/' + id + '/policy', 1, id));
    expect(initial.status).toBe(200);
    const policy = (await initial.json()).policy as Record<string, unknown>;
    expect(policy).toMatchObject({ sourceConfigurationId: id, status: 'unreviewed' });
    expect(() => assertSourceCapabilities(id, ['jobs.discover'])).toThrow(/not approved/i);

    const saved = await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, restrictedPolicy(policy)));
    expect(saved.status).toBe(200);
    expect((await saved.json()).policy).toMatchObject({
      sourceConfigurationId: id,
      status: 'restricted',
      retentionDays: 30,
      requestsPerMinute: 20,
      maxPages: 5
    });
    const reread = await getPolicy(event('GET', '/api/sources/' + id + '/policy', 1, id));
    expect((await reread.json()).policy.status).toBe('restricted');
  });

  it('rejects approvals without permission basis, HTTPS evidence, or a valid capability identifier', async () => {
    const id = await createPublicPageSource();
    const response = await getPolicy(event('GET', '/api/sources/' + id + '/policy', 1, id));
    const policy = (await response.json()).policy as Record<string, unknown>;
    const base = restrictedPolicy(policy);
    const capabilities = base.capabilities as Array<Record<string, unknown>>;
    capabilities[0] = { ...capabilities[0], allowed: true };

    const missingBasis = await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, {
      ...base, status: 'approved', evidenceUrl: 'https://docs.example.test/terms', capabilities
    }));
    expect(missingBasis.status).toBe(400);
    expect((await missingBasis.json()).error).toMatch(/permission basis/i);

    const unsupported = await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, {
      ...base,
      capabilities: [...capabilities, {
        capability: 'applications.submit',
        allowed: true,
        usesDefault: false,
        permissionBasis: 'written_authorization',
        evidenceUrl: 'https://docs.example.test/authorization'
      }]
    }));
    expect(unsupported.status).toBe(400);

    const insecureEvidence = await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, {
      ...base, status: 'approved', evidenceUrl: 'http://docs.example.test/terms',
      capabilities: capabilities.map((item) => ({
        ...item,
        permissionBasis: item.allowed ? 'api_documentation' : null,
        evidenceUrl: null
      }))
    }));
    expect(insecureEvidence.status).toBe(400);
  });

  it('requires exact capability grants and revokes them when policy is revoked', async () => {
    const id = await createPublicPageSource();
    const response = await getPolicy(event('GET', '/api/sources/' + id + '/policy', 1, id));
    const policy = (await response.json()).policy as Record<string, unknown>;
    const base = restrictedPolicy(policy);
    const capabilities = (base.capabilities as Array<Record<string, unknown>>).map((item, index) => ({
      ...item,
      allowed: index === 0,
      permissionBasis: index === 0 ? 'api_documentation' : null,
      evidenceUrl: null
    }));
    const approved = await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, {
      ...base,
      status: 'approved',
      evidenceUrl: 'https://docs.example.test/greenhouse',
      capabilities
    }));
    expect(approved.status).toBe(200);
    const approvedPolicy = (await approved.json()).policy;
    expect(approvedPolicy.status).toBe('approved');
    expect(approvedPolicy.capabilities.filter((item: { allowed: boolean }) => item.allowed)).toHaveLength(1);

    const invalidPastExpiry = await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, {
      ...base,
      status: 'approved',
      evidenceUrl: 'https://docs.example.test/greenhouse',
      approvalExpiresAt: new Date(Date.now() - 60_000).toISOString(),
      capabilities
    }));
    expect(invalidPastExpiry.status).toBe(400);

    getDatabase().sqlite.prepare(
      'UPDATE source_access_policies SET approval_expires_at=? WHERE source_configuration_id=?'
    ).run(new Date(Date.now() - 60_000).toISOString(), id);
    const expired = await getPolicy(event('GET', '/api/sources/' + id + '/policy', 1, id));
    expect(expired.status).toBe(200);
    const expiredPolicy = (await expired.json()).policy;
    expect(expiredPolicy.status).toBe('expired');
    expect(expiredPolicy.capabilities.every((item: { allowed: boolean }) => !item.allowed)).toBe(true);

    const revoked = await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, {
      ...base,
      status: 'revoked',
      reviewNotes: 'Permission withdrawn.',
      capabilities: (base.capabilities as Array<Record<string, unknown>>)
    }));
    expect(revoked.status).toBe(200);
    const revokedPolicy = (await revoked.json()).policy;
    expect(revokedPolicy.status).toBe('revoked');
    expect(revokedPolicy.capabilities.every((item: { allowed: boolean }) => !item.allowed)).toBe(true);
  });

  it('rejects malformed bodies, out-of-range rate limits, and unknown fields', async () => {
    const id = await createPublicPageSource();
    expect((await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, {
      ...restrictedPolicy({ capabilities: [] }),
      requestsPerMinute: 121
    }))).status).toBe(400);
    expect((await putPolicy(event('PUT', '/api/sources/' + id + '/policy', 1, id, {
      ...restrictedPolicy({ capabilities: [] }),
      unexpected: true
    }))).status).toBe(400);
    const malformed = {
      locals: { ownerId: 1 },
      params: { id },
      request: new Request('http://127.0.0.1/api/sources/' + id + '/policy', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: '{'
      })
    } as never;
    expect((await putPolicy(malformed)).status).toBe(400);
  });
});
