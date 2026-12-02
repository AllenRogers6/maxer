import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { searchEmployerBoardDirectory, setEmployerBoardEnabled } from './employer-boards.js';
import { addSource, updateSourceEnabled } from './jobs.js';
import { approveSourcePoliciesInBulk } from './employer-board-policy-bulk.js';
import { SOURCE_ADAPTERS, listSourceAdapters } from './source-adapters.js';
import {
  assertSourceCapabilities,
  getSourceAccessPolicy,
  getSourceAccessPolicies,
  getSourceAccessDefaults,
  listSourceAccessPolicies,
  isSourceCapabilityAllowed,
  consumeSourceRequestBudget,
  saveSourceAccessPolicy,
  saveSourceAccessDefaults,
  saveSourceCapabilityOverrides
} from './source-access.js';

const getSourceAccessPoliciesForTest = getSourceAccessPolicies;

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-source-access-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('shared source adapter registry', () => {
  it('provides one typed adapter contract for every configured feed kind', () => {
    expect(listSourceAdapters().map((adapter) => adapter.kind).toSorted()).toEqual([
      'adzuna', 'ashby', 'bamboohr', 'breezy', 'careeronestop', 'greenhouse', 'himalayas', 'icims', 'jazzhr', 'jobicy', 'jooble', 'lever', 'neogov', 'oracle_recruiting', 'paylocity', 'personio', 'public_page', 'recruitee', 'remoteok', 'rippling', 'smartrecruiters', 'successfactors', 'teamtailor', 'ukg', 'usajobs', 'workable', 'workday'
    ]);
    for (const adapter of listSourceAdapters()) {
      expect(adapter.endpointHost).toBeTruthy();
      expect(adapter.documentationUrl).toMatch(/^https:\/\//);
      expect(adapter.capabilities).toContain('jobs.discover');
      expect(SOURCE_ADAPTERS[adapter.kind]).toBe(adapter);
    }
  });
});

describe('source access policy registry', () => {
  it('does not require per-employer permission approval for documented ATS APIs', () => {
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Unreviewed Policy Employer',
      identifier: 'unreviewed-policy-employer'
    });
    const policy = getSourceAccessPolicy(source.id);
    expect(policy?.status).toBe('unreviewed');
    expect(policy?.accessType).toBe('employer_ats');
    expect(policy?.host).toBe('boards-api.greenhouse.io');
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);
    expect(listSourceAccessPolicies().some((item) => item.sourceConfigurationId === source.id)).toBe(false);
    expect(() => assertSourceCapabilities(source.id, ['jobs.discover', 'jobs.fetch_details', 'jobs.store', 'jobs.display'])).not.toThrow(Error);
  });

  it('applies global source defaults and keeps trusted-source overrides independent', () => {
    const defaults = getSourceAccessDefaults();
    expect(defaults).toMatchObject({
      'jobs.discover': true,
      'jobs.fetch_details': true,
      'jobs.store': true,
      'jobs.display': true
    });
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Source Defaults Employer',
      identifier: 'source-defaults-employer'
    });
    const initial = getSourceAccessPolicy(source.id)!;
    expect(initial.capabilities.every((item) => item.usesDefault)).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);

    const overrides = initial.capabilities.map((item) => ({
      capability: item.capability,
      usesDefault: item.capability !== 'jobs.discover',
      allowed: false
    }));
    const saved = saveSourceCapabilityOverrides(source.id, overrides);
    expect(saved.capabilities.find((item) => item.capability === 'jobs.discover')).toMatchObject({
      usesDefault: false,
      allowed: false
    });
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
    expect(() => assertSourceCapabilities(source.id, ['jobs.discover'])).toThrow(Error);

    saveSourceAccessDefaults({ ...defaults, 'jobs.fetch_details': false });
    expect(isSourceCapabilityAllowed(source.id, 'jobs.fetch_details')).toBe(false);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
    const explicitOverride = saveSourceCapabilityOverrides(source.id, initial.capabilities.map((item) => ({
      capability: item.capability,
      usesDefault: item.capability !== 'jobs.discover',
      allowed: item.capability === 'jobs.discover'
    })));
    expect(explicitOverride.capabilities.find((item) => item.capability === 'jobs.discover')).toMatchObject({
      allowed: true,
      usesDefault: false,
      permissionBasis: 'api_documentation',
      evidenceUrl: expect.stringMatching(/^https:\/\//)
    });
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);
    saveSourceAccessDefaults(defaults);
  });

  it('approves multiple source policies from one batched policy read', () => {
    const first = addSource({
      kind: 'public_page',
      displayName: 'Bulk policy source one',
      identifier: 'https://bulk-one.example.test/careers'
    });
    const second = addSource({
      kind: 'public_page',
      displayName: 'Bulk policy source two',
      identifier: 'https://bulk-two.example.test/careers'
    });
    const evidenceUrl = 'https://example.test/owner-confirmed-authorization';

    const result = approveSourcePoliciesInBulk([
      { sourceId: first.id, evidenceUrl, permissionBasis: 'written_authorization' },
      { sourceId: second.id, evidenceUrl, permissionBasis: 'written_authorization' },
      { sourceId: first.id, evidenceUrl, permissionBasis: 'written_authorization' },
      { sourceId: '00000000-0000-4000-8000-000000000000', evidenceUrl, permissionBasis: 'written_authorization' }
    ]);

    expect(result.approved).toBe(2);
    expect(result.failed).toHaveLength(2);
    expect(result.failed[0]).toMatchObject({ sourceId: first.id, error: 'Duplicate source identifier.' });
    expect(result.failed[1]?.sourceId).toBe('00000000-0000-4000-8000-000000000000');

    const policies = getSourceAccessPoliciesForTest([first.id, second.id]);
    for (const id of [first.id, second.id]) {
      expect(policies[id]?.status).toBe('approved');
      expect(policies[id]?.capabilities.every((item) => item.allowed && item.permissionBasis === 'written_authorization')).toBe(true);
    }
  });

  it('creates trusted sources disabled when a required global permission is denied', () => {
    const defaults = getSourceAccessDefaults();
    saveSourceAccessDefaults({ ...defaults, 'jobs.store': false });
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Globally Restricted Feed',
      identifier: 'globally-restricted-feed'
    });
    const configured = getDatabase().sqlite.prepare('SELECT enabled FROM source_configurations WHERE id = ?')
      .get(source.id) as { enabled: number };
    expect(configured.enabled).toBe(0);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.store')).toBe(false);
    expect(() => updateSourceEnabled(source.id, true)).toThrow(Error);
    saveSourceAccessDefaults(defaults);
  });

  it('uses global defaults only after evidence-backed sources are approved', () => {
    const defaults = getSourceAccessDefaults();
    const source = addSource({
      kind: 'public_page',
      displayName: 'Inherited Permission Careers',
      identifier: 'https://inherited.example.org/jobs'
    });
    const initial = getSourceAccessPolicy(source.id)!;
    expect(initial.status).toBe('unreviewed');
    expect(initial.capabilities.filter((item) => item.capability.startsWith('jobs.')).every((item) => item.allowed && item.usesDefault)).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);

    const evidenceUrl = 'https://inherited.example.org/terms';
    const approved = saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl,
      termsUrl: evidenceUrl,
      attributionText: null,
      retentionDays: null,
      requestsPerMinute: 4,
      maxPages: 8,
      reviewNotes: 'Source terms reviewed.',
      capabilities: initial.capabilities.map((item) => ({
        capability: item.capability,
        allowed: item.allowed,
        usesDefault: true,
        permissionBasis: 'terms_of_service',
        evidenceUrl: null
      }))
    });
    expect(approved.capabilities.filter((item) => item.capability.startsWith('jobs.')).every((item) => item.usesDefault)).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);

    saveSourceAccessDefaults({ ...defaults, 'jobs.discover': false });
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
    const savedWhileDisabled = saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl,
      termsUrl: evidenceUrl,
      attributionText: null,
      retentionDays: null,
      requestsPerMinute: 4,
      maxPages: 8,
      reviewNotes: 'Keep the approved source evidence while inheriting a disabled global default.',
      capabilities: approved.capabilities.map((item) => ({
        capability: item.capability,
        allowed: item.allowed,
        usesDefault: true,
        permissionBasis: 'terms_of_service',
        evidenceUrl: null
      }))
    });
    expect(savedWhileDisabled.capabilities.every((item) => item.usesDefault)).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
    saveSourceAccessDefaults(defaults);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);

    saveSourceAccessDefaults({ ...defaults, 'jobs.discover': false });
    const overridden = saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl,
      termsUrl: evidenceUrl,
      attributionText: null,
      retentionDays: null,
      requestsPerMinute: 4,
      maxPages: 8,
      reviewNotes: 'Explicit source-specific discovery override.',
      capabilities: approved.capabilities.map((item) => ({
        capability: item.capability,
        allowed: item.capability === 'jobs.discover' ? true : item.allowed,
        usesDefault: item.capability !== 'jobs.discover',
        permissionBasis: 'terms_of_service',
        evidenceUrl: null
      }))
    });
    expect(overridden.capabilities.find((item) => item.capability === 'jobs.discover')).toMatchObject({
      allowed: true,
      usesDefault: false
    });
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);
    saveSourceAccessDefaults(defaults);
  });

  it('allows only documented public ATS APIs without per-employer permission records', () => {
    for (const entry of [
      { kind: 'ashby' as const, identifier: 'public-ashby-board' },
      { kind: 'smartrecruiters' as const, identifier: 'public-smartrecruiters-company' },
      { kind: 'workday' as const, identifier: 'target.wd5.myworkdayjobs.com/targetcareers' },
      { kind: 'workable' as const, identifier: 'example-retail' },
      { kind: 'personio' as const, identifier: 'example-retail' },
      { kind: 'careeronestop' as const, identifier: 'us' },
      { kind: 'jooble' as const, identifier: 'us' }
    ]) {
      const source = addSource({
        kind: entry.kind,
        displayName: entry.identifier,
        identifier: entry.identifier
      });
      expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);
      expect(() => assertSourceCapabilities(source.id, [
        'jobs.discover', 'jobs.fetch_details', 'jobs.store', 'jobs.display'
      ])).not.toThrow(Error);
      expect(listSourceAccessPolicies().some((policy) => policy.sourceConfigurationId === source.id)).toBe(false);
    }
  });

  it('requires evidence for each granted operation and persists individual permissions', () => {
    const source = addSource({
      kind: 'lever',
      displayName: 'Reviewed Policy Employer',
      identifier: 'reviewed-policy-employer'
    });
    const initial = getSourceAccessPolicy(source.id);
    expect(initial).not.toBeNull();
    const capabilities = initial!.capabilities.map((item) => ({
      capability: item.capability,
      allowed: true,
      permissionBasis: 'written_authorization' as const,
      evidenceUrl: 'https://permissions.example.test/lever'
    }));

    expect(() => saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl: null,
      termsUrl: null,
      attributionText: null,
      retentionDays: null,
      requestsPerMinute: 10,
      maxPages: 1,
      reviewNotes: null,
      capabilities
    })).toThrow(/documentation or terms evidence/i);

    const saved = saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl: 'https://permissions.example.test/lever',
      termsUrl: 'https://permissions.example.test/terms',
      attributionText: 'Listing attribution required.',
      retentionDays: 90,
      requestsPerMinute: 8,
      maxPages: 1,
      reviewNotes: 'Reviewed test fixture.',
      capabilities
    });
    expect(saved.status).toBe('approved');
    expect(saved.reviewedAt).toBeTruthy();
    expect(saved.approvalExpiresAt).toBeTruthy();
    expect(Date.parse(saved.approvalExpiresAt!) > Date.now()).toBe(true);
    expect(saved.capabilities.every((item) => item.allowed && item.permissionBasis === 'written_authorization')).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(true);
    expect(() => assertSourceCapabilities(source.id, ['jobs.discover', 'jobs.store', 'jobs.display'])).not.toThrow(Error);

    const revoked = saveSourceAccessPolicy(source.id, {
      status: 'revoked',
      evidenceUrl: saved.evidenceUrl,
      termsUrl: saved.termsUrl,
      attributionText: saved.attributionText,
      retentionDays: saved.retentionDays,
      requestsPerMinute: saved.requestsPerMinute,
      maxPages: saved.maxPages,
      reviewNotes: 'Permission withdrawn.',
      capabilities: saved.capabilities
    });
    expect(revoked.status).toBe('revoked');
    expect(revoked.capabilities.every((item) => !item.allowed)).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
    expect(() => assertSourceCapabilities(source.id, ['jobs.discover'])).toThrow(Error);
  });

  it('does not permit grants outside an adapter declared capability set', () => {
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Capability Boundary Employer',
      identifier: 'capability-boundary-employer'
    });
    const initial = getSourceAccessPolicy(source.id)!;
    expect(() => saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl: 'https://permissions.example.test/greenhouse',
      termsUrl: null,
      attributionText: null,
      retentionDays: null,
      requestsPerMinute: 10,
      maxPages: 1,
      reviewNotes: null,
      capabilities: [...initial.capabilities.map((item) => ({
        capability: item.capability,
        allowed: false,
        permissionBasis: null,
        evidenceUrl: null
      })), {
        capability: 'applications.submit',
        allowed: true,
        permissionBasis: 'written_authorization',
        evidenceUrl: 'https://permissions.example.test/greenhouse'
      }]
    })).toThrow(/does not support/i);
  });
});


describe('employer-specific ATS approval', () => {
  it('creates tenant ATS sources disabled and requires all permissions before enabling', () => {
    const source = addSource({
      kind: 'bamboohr',
      displayName: 'BambooHR Tenant',
      identifier: 'https://tenant.bamboohr.com/careers/list'
    });
    const configured = getDatabase().sqlite.prepare('SELECT enabled FROM source_configurations WHERE id = ?')
      .get(source.id) as { enabled: number };
    expect(configured.enabled).toBe(0);
    expect(() => updateSourceEnabled(source.id, true)).toThrow(/not approved/i);

    const initial = getSourceAccessPolicy(source.id)!;
    const evidenceUrl = 'https://tenant.bamboohr.com/terms';
    const approved = saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl,
      termsUrl: evidenceUrl,
      attributionText: null,
      retentionDays: 90,
      requestsPerMinute: 4,
      maxPages: 20,
      reviewNotes: 'Tenant feed access reviewed.',
      capabilities: initial.capabilities.map((item) => ({
        capability: item.capability,
        allowed: true,
        permissionBasis: 'written_authorization',
        evidenceUrl
      }))
    });
    expect(approved.status).toBe('approved');
    expect(updateSourceEnabled(source.id, true)).toBe(true);

    getDatabase().sqlite.prepare('UPDATE source_access_policies SET approval_expires_at = ? WHERE id = ?')
      .run(new Date(Date.now() - 1000).toISOString(), approved.id);
    expect(getSourceAccessPolicy(source.id)?.status).toBe('expired');
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
    expect(() => updateSourceEnabled(source.id, true)).toThrow(/not approved/i);
  });
});

describe('public career page source access', () => {
  it('starts disabled, requires all job permissions, and requires a recent successful preview', () => {
    const source = addSource({
      kind: 'public_page',
      displayName: 'Example Careers',
      identifier: 'https://careers.example.org/jobs'
    });
    const config = getDatabase().sqlite.prepare('SELECT enabled FROM source_configurations WHERE id = ?').get(source.id) as { enabled: number };
    expect(config.enabled).toBe(0);
    const initial = getSourceAccessPolicy(source.id);
    expect(initial?.accessType).toBe('public_page');
    expect(initial?.host).toBe('careers.example.org');
    expect(initial?.capabilities.filter((item) => item.capability.startsWith('jobs.')).every((item) => item.allowed && item.usesDefault)).toBe(true);
    expect(isSourceCapabilityAllowed(source.id, 'jobs.discover')).toBe(false);
    expect(() => updateSourceEnabled(source.id, true)).toThrow(/test and preview/i);

    const saved = saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl: 'https://careers.example.org/terms',
      termsUrl: 'https://careers.example.org/terms',
      attributionText: null,
      retentionDays: 90,
      requestsPerMinute: 4,
      maxPages: 8,
      reviewNotes: 'Public job pages explicitly reviewed.',
      capabilities: initial!.capabilities.map((item) => ({
        capability: item.capability,
        allowed: true,
        permissionBasis: 'terms_of_service',
        evidenceUrl: 'https://careers.example.org/terms'
      }))
    });
    expect(saved.capabilities.every((item) => item.allowed)).toBe(true);
    expect(() => updateSourceEnabled(source.id, true)).toThrow(/test and preview/i);
    getDatabase().sqlite.prepare('UPDATE source_configurations SET last_tested_at = ?, last_test_error = NULL WHERE id = ?')
      .run(new Date().toISOString(), source.id);
    expect(updateSourceEnabled(source.id, true)).toBe(true);
    saveSourceAccessPolicy(source.id, {
      status: 'approved',
      evidenceUrl: saved.evidenceUrl,
      termsUrl: saved.termsUrl,
      attributionText: saved.attributionText,
      retentionDays: saved.retentionDays,
      requestsPerMinute: saved.requestsPerMinute,
      maxPages: saved.maxPages,
      reviewNotes: 'Re-reviewed the permission record.',
      capabilities: saved.capabilities
    });
    const afterPolicyChange = getDatabase().sqlite.prepare('SELECT enabled, last_tested_at AS lastTestedAt FROM source_configurations WHERE id = ?')
      .get(source.id) as { enabled: number; lastTestedAt: string | null };
    expect(afterPolicyChange.enabled).toBe(0);
    expect(afterPolicyChange.lastTestedAt).toBeNull();
  });

  it('enforces each source request window independently and resets after one minute', () => {
    const first = addSource({
      kind: 'public_page',
      displayName: 'Budget Source One',
      identifier: 'https://one.example.org/careers'
    });
    const second = addSource({
      kind: 'public_page',
      displayName: 'Budget Source Two',
      identifier: 'https://two.example.org/careers'
    });
    const now = Date.now();
    expect(consumeSourceRequestBudget(first.id, 1, now)).toBe(true);
    expect(consumeSourceRequestBudget(first.id, 1, now + 1000)).toBe(false);
    expect(consumeSourceRequestBudget(second.id, 1, now + 1000)).toBe(true);
    expect(consumeSourceRequestBudget(first.id, 1, now + 61_000)).toBe(true);
  });
});


describe('retailer employer board imports', () => {
  it('adds curated career pages as disabled sources pending explicit permission review', () => {
    const result = searchEmployerBoardDirectory({ query: 'Walmart', provider: 'career_page', page: 1, pageSize: 10 });
    expect(result.total).toBe(1);
    const walmart = result.boards[0]!;
    expect(walmart).toMatchObject({ name: 'Walmart', kind: 'career_page', configured: false });

    const added = setEmployerBoardEnabled(walmart.id, true);
    expect(added).toMatchObject({
      name: 'Walmart',
      kind: 'career_page',
      configured: true,
      enabled: false,
      permissionStatus: 'unreviewed'
    });
    expect(added.sourceId).toBeTruthy();
    const policy = getSourceAccessPolicy(added.sourceId!);
    expect(policy?.status).toBe('unreviewed');
    expect(policy?.capabilities.filter((item) => item.capability.startsWith('jobs.')).every((item) => item.allowed && item.usesDefault)).toBe(true);
    expect(isSourceCapabilityAllowed(added.sourceId!, 'jobs.discover')).toBe(false);

    const repeated = setEmployerBoardEnabled(walmart.id, true);
    expect(repeated.sourceId).toBe(added.sourceId);
    const configured = getDatabase().sqlite.prepare(
      "SELECT COUNT(*) AS count FROM source_configurations WHERE kind = 'public_page' AND identifier = ?"
    ).get('https://careers.walmart.com/us/en') as { count: number };
    expect(configured.count).toBe(1);
  });

  it('connects the curated Blufox Mobile retailer board through Workable', () => {
    const result = searchEmployerBoardDirectory({ query: 'Blufox Mobile', provider: 'workable', page: 1, pageSize: 10 });
    expect(result.total).toBe(1);
    const board = setEmployerBoardEnabled(result.boards[0]!.id, true);
    expect(board).toMatchObject({
      name: 'Blufox Mobile',
      kind: 'workable',
      identifier: 'blufox-mobile',
      configured: true,
      enabled: true
    });
    expect(board.sourceId).toBeTruthy();
    expect(getDatabase().sqlite.prepare(
      "SELECT enabled FROM source_configurations WHERE id = ? AND kind = 'workable'"
    ).get(board.sourceId!) as { enabled: number }).toEqual({ enabled: 1 });
  });

  it.each([
    ['Target', 'target.wd5.myworkdayjobs.com/targetcareers'],
    ["Kohl's", 'kohls.wd504.myworkdayjobs.com/kohlscareers'],
    ['Nordstrom', 'nordstrom.wd501.myworkdayjobs.com/nordstrom_careers']
  ])('connects %s directly to the unified Workday job source pipeline', (name, identifier) => {
    const result = searchEmployerBoardDirectory({ query: name, provider: 'workday', page: 1, pageSize: 10 });
    expect(result.total).toBe(1);
    const board = setEmployerBoardEnabled(result.boards[0]!.id, true);
    expect(board).toMatchObject({
      name,
      kind: 'workday',
      identifier,
      configured: true,
      enabled: true
    });
    expect(board.sourceId).toBeTruthy();
  });
});
