import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'parse5';
import {
  APPLICATION_ADAPTER_IDS,
  APPLICATION_ADAPTER_REGISTRY,
  getApplicationAdapterFieldSelector,
  getApplicationAdapterSubmissionSpec,
  getApplicationAdapterUploadSpec,
  getApplicationAdapterMaturity,
  getApplicationPlatformSupport,
  isApplicationAdapterCapabilitySupported,
  isApplicationAdapterApiSubmissionPath,
  isApplicationAdapterHost,
  isApplicationAdapterUploadFileAllowed,
  isApplicationAdapterUploadContentAllowed,
  resolveApplicationAdapterUrl
} from './application-adapters.js';

const fixtures: Array<{ id: typeof APPLICATION_ADAPTER_IDS[number]; host: string; path: string }> = [
  { id: 'greenhouse', host: 'job-boards.greenhouse.io', path: '/acme/jobs/123/apply' },
  { id: 'lever', host: 'jobs.lever.co', path: '/acme/123' },
  { id: 'ashby', host: 'jobs.ashbyhq.com', path: '/acme/123' },
  { id: 'workday', host: 'tenant.myworkdayjobs.com', path: '/en-US/acme/job/123' },
  { id: 'icims', host: 'careers-company.icims.com', path: '/jobs/123' },
  { id: 'smartrecruiters', host: 'jobs.smartrecruiters.com', path: '/acme/123' },
  { id: 'custom', host: 'careers.sampleco-recruiting.com', path: '/careers/apply/123' },
  { id: 'oracle-taleo', host: 'careers.example.taleo.net', path: '/careersection/jobs/jobdetail.ftl' },
  { id: 'successfactors', host: 'jobs.example.successfactors.com', path: '/job/123' },
  { id: 'bamboohr', host: 'jobs.example.bamboohr.com', path: '/careers/123' },
  { id: 'adp', host: 'jobs.adp.com', path: '/position/123' },
  { id: 'ukg', host: 'recruiting.ultipro.com', path: '/company/Jobs/123' },
  { id: 'jobvite', host: 'jobs.jobvite.com', path: '/example/job/123' },
  { id: 'workable', host: 'apply.workable.com', path: '/example/j/123' },
  { id: 'jazzhr', host: 'applytojob.com', path: '/apply/123' },
  { id: 'breezyhr', host: 'jobs.example.breezy.hr', path: '/p/123' },
  { id: 'recruitee', host: 'jobs.example.recruitee.com', path: '/o/123' },
  { id: 'teamtailor', host: 'jobs.example.teamtailor.com', path: '/jobs/123' },
  { id: 'pinpoint', host: 'jobs.example.pinpointhq.com', path: '/en/postings/123' },
  { id: 'rippling', host: 'ats.rippling.com', path: '/example/jobs/123' },
  { id: 'comeet', host: 'jobs.example.comeet.com', path: '/jobs/123' },
  { id: 'personio', host: 'example.jobs.personio.com', path: '/job/123' },
  { id: 'zoho-recruit', host: 'recruit.zohorecruit.com', path: '/jobs/123' },
  { id: 'avature', host: 'careers.example.avature.net', path: '/careers/123' },
  { id: 'phenom', host: 'jobs.phenompeople.com', path: '/global/en/job/123' },
  { id: 'eightfold', host: 'jobs.eightfold.ai', path: '/careers/job/123' },
  { id: 'clearcompany', host: 'careers.clearcompany.com', path: '/jobs/123' },
  { id: 'dayforce', host: 'jobs.dayforcehcm.com', path: '/en-US/company/CANDIDATEPORTAL/jobs/123' },
  { id: 'paylocity', host: 'recruiting.paylocity.com', path: '/recruiting/jobs/123' },
  { id: 'paycom', host: 'careers.paycom.com', path: '/jobs/123' },
  { id: 'careerplug', host: 'jobs.careerplug.com', path: '/jobs/123' },
  { id: 'applicantpro', host: 'careers.applicantpro.com', path: '/jobs/123' },
  { id: 'jobscore', host: 'careers.jobscore.com', path: '/jobs/123' },
  { id: 'fountain', host: 'jobs.fountain.com', path: '/apply/123' },
  { id: 'workstream', host: 'jobs.workstream.us', path: '/apply/123' },
  { id: 'hireology', host: 'jobs.hireology.com', path: '/apply/123' },
  { id: 'bullhorn', host: 'careers.bullhorn.com', path: '/jobs/123' }
];

const specialised = new Set(['greenhouse','lever','ashby','workday','icims','smartrecruiters']);

interface HtmlFixtureNode {
  nodeName: string;
  tagName?: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: HtmlFixtureNode[];
  parentNode?: HtmlFixtureNode;
}

function parseHtmlFixture(markup: string): HtmlFixtureNode[] {
  const root = parse(markup) as unknown as HtmlFixtureNode;
  const elements: HtmlFixtureNode[] = [];
  const visit = (node: HtmlFixtureNode, parent?: HtmlFixtureNode) => {
    if (parent) node.parentNode = parent;
    if (node.tagName) elements.push(node);
    for (const child of node.childNodes ?? []) visit(child, node);
  };
  visit(root);
  return elements;
}

function matchesCompoundSelector(node: HtmlFixtureNode, selector: string): boolean {
  let remaining = selector.trim();
  const tag = /^([a-z][a-z0-9-]*|\*)/i.exec(remaining);
  if (tag) {
    if (tag[1] !== '*' && node.tagName !== tag[1]!.toLowerCase()) return false;
    remaining = remaining.slice(tag[0].length);
  }
  const attributes = new Map((node.attrs ?? []).map((attribute) => [attribute.name.toLowerCase(), attribute.value]));
  while (remaining) {
    if (remaining.startsWith('#') || remaining.startsWith('.')) {
      const kind = remaining[0];
      const match = /^([#.])([a-z0-9_-]+)/i.exec(remaining);
      if (!match) return false;
      const value = match[2]!;
      if (kind === '#' && attributes.get('id') !== value) return false;
      if (kind === '.' && !(attributes.get('class') ?? '').split(/\s+/).includes(value)) return false;
      remaining = remaining.slice(match[0].length);
      continue;
    }
    if (remaining.startsWith('[')) {
      const match = /^\[([a-z0-9_:-]+)(\*=|=)?(?:"([^"]*)"|'([^']*)'|([^\]]+))?\]/i.exec(remaining);
      if (!match) return false;
      const actual = attributes.get(match[1]!.toLowerCase());
      if (actual === undefined) return false;
      const expected = (match[3] ?? match[4] ?? match[5] ?? '').trim();
      if (match[2] === '=' && actual !== expected) return false;
      if (match[2] === '*=' && !actual.includes(expected)) return false;
      remaining = remaining.slice(match[0].length);
      continue;
    }
    return false;
  }
  return true;
}

function matchesDescendantSelector(node: HtmlFixtureNode, selector: string): boolean {
  const parts = selector.trim().split(/\s+/).filter(Boolean);
  if (!parts.length || !matchesCompoundSelector(node, parts.at(-1)!)) return false;
  let current = node.parentNode;
  for (let index = parts.length - 2; index >= 0; index -= 1) {
    while (current && !matchesCompoundSelector(current, parts[index]!)) current = current.parentNode;
    if (!current) return false;
    current = current.parentNode;
  }
  return true;
}

function fixtureMarkup(platformId: typeof APPLICATION_ADAPTER_IDS[number]): string {
  if (specialised.has(platformId)) {
    return readFileSync(new URL('./server/fixtures/ats/' + platformId + '.html', import.meta.url), 'utf8');
  }
  const control = '<label>Given name<input name="firstName" type="text"></label><label>Contact email<input name="email" type="email"></label><label>Work history<textarea name="experience"></textarea></label>';
  const wrappers: Partial<Record<typeof APPLICATION_ADAPTER_IDS[number], string>> = {
    greenhouse: '<div id="application_form">' + control + '</div>',
    lever: '<div class="application-form">' + control + '</div>',
    ashby: '<div data-testid="application-form">' + control + '</div>',
    workday: '<div data-automation-id="formField">' + control + '</div>',
    icims: '<div id="jobapp">' + control + '</div>',
    smartrecruiters: '<div data-test="application-form">' + control + '</div>'
  };
  return wrappers[platformId] ?? '<form aria-label="Application">' + control + '</form>';
}

function matchingFixtureControls(platformId: typeof APPLICATION_ADAPTER_IDS[number]): HtmlFixtureNode[] {
  const nodes = parseHtmlFixture(fixtureMarkup(platformId));
  const selectors = getApplicationAdapterFieldSelector(platformId).split(',').map((selector) => selector.trim()).filter(Boolean);
  return nodes.filter((node) =>
    ['input', 'textarea', 'select'].includes(node.tagName ?? '') &&
    selectors.some((selector) => matchesDescendantSelector(node, selector))
  );
}

describe('adapter-specific React/API submission endpoints', () => {
  it.each([
    ['greenhouse', 'https://job-boards.greenhouse.io/api/v1/applications/123/submit'],
    ['lever', 'https://jobs.lever.co/api/v1/postings/123/apply'],
    ['ashby', 'https://jobs.ashbyhq.com/api/applications'],
    ['workday', 'https://tenant.myworkdayjobs.com/wday/cxs/tenant/site/jobApplication'],
    ['icims', 'https://careers-company.icims.com/api/apply'],
    ['smartrecruiters', 'https://jobs.smartrecruiters.com/api/applications/123']
  ] as const)('accepts a recognizable same-origin final application path for %s', (platform, url) => {
    expect(isApplicationAdapterApiSubmissionPath(platform, url)).toBe(true);
  });

  it('does not infer generic apply endpoints for recognition-only adapters', () => {
    for (const platform of APPLICATION_ADAPTER_IDS.filter((id) => !specialised.has(id))) {
      expect(isApplicationAdapterApiSubmissionPath(platform, 'https://jobs.example.test/api/apply')).toBe(false);
    }
  });

  it('rejects upload, attachment, token, profile, and analytics paths for every adapter', () => {
    for (const platform of APPLICATION_ADAPTER_IDS) {
      for (const path of [
        '/api/uploads/resume',
        '/api/attachments',
        '/api/application/files',
        '/api/auth/token',
        '/api/profile',
        '/api/analytics/events'
      ]) {
        expect(isApplicationAdapterApiSubmissionPath(platform, 'https://jobs.example.test' + path)).toBe(false);
      }
    }
  });

  it('requires HTTPS and rejects userinfo, non-default ports, and malformed URLs', () => {
    expect(isApplicationAdapterApiSubmissionPath('greenhouse', 'http://job-boards.greenhouse.io/apply')).toBe(false);
    expect(isApplicationAdapterApiSubmissionPath('greenhouse', 'https://user@job-boards.greenhouse.io/apply')).toBe(false);
    expect(isApplicationAdapterApiSubmissionPath('greenhouse', 'https://job-boards.greenhouse.io:8443/apply')).toBe(false);
    expect(isApplicationAdapterApiSubmissionPath('greenhouse', 'not-a-url')).toBe(false);
  });
});

describe('adapter-specific upload and submission transport specs', () => {
  it('uses stricter limits and rendered storage evidence for Greenhouse uploads', () => {
    expect(getApplicationAdapterUploadSpec('greenhouse')).toMatchObject({
      maxFileBytes: 100_000_000,
      maxTotalBytes: 100_000_000,
      confirmation: 'rendered-item-and-storage-evidence'
    });
  });

  it('applies conservative upload preflight for other ATS adapters', () => {
    expect(getApplicationAdapterUploadSpec('lever')).toMatchObject({
      maxFileBytes: 10 * 1024 * 1024,
      maxTotalBytes: 30 * 1024 * 1024,
      maxFileCount: 10
    });
    expect(isApplicationAdapterUploadFileAllowed('lever', 'resume.pdf', 'application/pdf')).toBe(true);
    expect(isApplicationAdapterUploadFileAllowed('lever', 'resume.exe', 'application/octet-stream')).toBe(false);
    expect(isApplicationAdapterUploadFileAllowed('lever', 'resume.pdf', 'application/x-msdownload')).toBe(false);
  });

  it('validates file signatures rather than trusting extensions or MIME labels alone', () => {
    expect(isApplicationAdapterUploadContentAllowed(
      'lever', 'resume.pdf', 'application/pdf',
      new TextEncoder().encode('%PDF-1.7')
    )).toBe(true);
    expect(isApplicationAdapterUploadContentAllowed(
      'lever', 'resume.pdf', 'application/pdf',
      new Uint8Array([0x4d, 0x5a, 0x90, 0x00])
    )).toBe(false);
    expect(isApplicationAdapterUploadContentAllowed(
      'lever', 'resume.png', 'image/png',
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    )).toBe(true);
    expect(isApplicationAdapterUploadContentAllowed(
      'lever', 'resume.txt', 'text/plain',
      new Uint8Array([0x41, 0x00, 0x42])
    )).toBe(false);
    expect(isApplicationAdapterUploadContentAllowed(
      'lever', 'resume.exe', 'application/octet-stream',
      new Uint8Array([0x4d, 0x5a, 0x90, 0x00])
    )).toBe(false);
  });

  it('enforces adapter maturity before exposing submission transports', () => {
    for (const id of APPLICATION_ADAPTER_IDS) {
      const spec = getApplicationAdapterSubmissionSpec(id);
      expect(spec.api.enabled).toBe(false);
      const supportsSpecializedSubmission = specialised.has(id);
      expect(spec.nativeForm.enabled).toBe(supportsSpecializedSubmission);
      expect(spec.apiCapture.enabled).toBe(supportsSpecializedSubmission);
      expect(spec.apiCapture.maxRequests).toBe(supportsSpecializedSubmission ? 1 : 0);
      expect(spec.responseConfirmation.status).toBe('manual-only');
      expect(spec.apiCapture.sameOriginOnly).toBe(true);
      expect(spec.apiCapture.exactRawBody).toBe(true);
      expect(spec.apiCapture.requiresSeparateUserAttestation).toBe(true);
    }
  });
});

describe('expanded ATS adapter registry fixtures', () => {
  it('does not confuse destination recognition with automation maturity', () => {
    for (const id of APPLICATION_ADAPTER_IDS) {
      const isSpecialized = specialised.has(id);
      const expectedMaturity = isSpecialized ? 'provider-specialized' : id === 'custom' ? 'generic-manual' : 'recognized-only';
      expect(getApplicationAdapterMaturity(id)).toBe(expectedMaturity);
      expect(isApplicationAdapterCapabilitySupported(id, 'open')).toBe(true);
      expect(isApplicationAdapterCapabilitySupported(id, 'autofill')).toBe(isSpecialized || id === 'custom');
      expect(isApplicationAdapterCapabilitySupported(id, 'submit')).toBe(isSpecialized);
    }
  });
  it('maps adapter maturity to truthful user-facing platform support levels', () => {
    for (const id of APPLICATION_ADAPTER_IDS) {
      const support = getApplicationPlatformSupport(id);
      expect(support.level).toBe(
        specialised.has(id) ? 'supported' : id === 'custom' ? 'limited' : 'manual'
      );
      expect(support.label).toBe(
        specialised.has(id) ? 'Supported' : id === 'custom' ? 'Limited' : 'Manual'
      );
    }
    expect(getApplicationPlatformSupport('indeed').level).toBe('manual');
    expect(getApplicationPlatformSupport('linkedin').level).toBe('manual');
    expect(getApplicationPlatformSupport('greenhouse-custom').level).toBe('manual');
    expect(getApplicationPlatformSupport('custom').level).toBe('limited');
    expect(getApplicationPlatformSupport(null).level).toBe('unavailable');
    expect(getApplicationPlatformSupport('unknown-provider').level).toBe('unavailable');
  });

  it('matches every registered adapter selector against a hermetic employer-form HTML fixture', () => {
    for (const id of APPLICATION_ADAPTER_IDS) {
      const matched = matchingFixtureControls(id);
      expect(matched.length).toBeGreaterThan(0);
      expect(matched.every((node) => ['input', 'textarea', 'select'].includes(node.tagName ?? ''))).toBe(true);
    }
  });

  it('registers every ATS in the supported application platform catalogue', () => {
    for (const fixture of fixtures) {
      expect(APPLICATION_ADAPTER_IDS).toContain(fixture.id);
      expect(APPLICATION_ADAPTER_REGISTRY[fixture.id].capabilities).toContain('open');
      expect(getApplicationAdapterFieldSelector(fixture.id)).toContain('input');
    }
  });

  it.each(fixtures)('resolves a provider-scoped fixture for $id', (fixture) => {
    const url = 'https://' + fixture.host + fixture.path;
    expect(isApplicationAdapterHost(fixture.host, fixture.id)).toBe(true);
    expect(resolveApplicationAdapterUrl(url)).toMatchObject({
      adapter: { id: fixture.id },
      host: fixture.host,
      url
    });
  });

  it.each(fixtures)('rejects a host-lookalike for $id', (fixture) => {
    const attacker = fixture.host + '.attacker.invalid';
    expect(isApplicationAdapterHost(attacker, fixture.id)).toBe(false);
    expect(resolveApplicationAdapterUrl('https://' + attacker + fixture.path)).toBeNull();
  });

  it('keeps the custom employer adapter isolated from known ATS and job board domains', () => {
    expect(isApplicationAdapterHost('careers.sampleco-recruiting.com', 'custom')).toBe(true);
    expect(isApplicationAdapterHost('jobs.example.com', 'custom')).toBe(false);
    expect(isApplicationAdapterHost('jobs.lever.co', 'custom')).toBe(false);
    expect(isApplicationAdapterHost('linkedin.com', 'custom')).toBe(false);
  });
});
