import { describe, expect, it } from 'vitest';
import {
  APPLICATION_ADAPTER_IDS,
  APPLICATION_ADAPTER_REGISTRY,
  getApplicationAdapterFieldSelector,
  getApplicationAdapterSubmissionSpec,
  getApplicationAdapterUploadSpec,
  isApplicationAdapterHost,
  isApplicationAdapterUploadFileAllowed,
  isApplicationAdapterUploadContentAllowed,
  resolveApplicationAdapterUrl
} from './application-adapters.js';

const fixtures: Array<{ id: typeof APPLICATION_ADAPTER_IDS[number]; host: string; path: string }> = [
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

  it('keeps JSON/API submission manual-only until exact serializers are verified', () => {
    for (const id of APPLICATION_ADAPTER_IDS) {
      const spec = getApplicationAdapterSubmissionSpec(id);
      expect(spec.nativeForm.enabled).toBe(true);
      expect(spec.nativeForm.methods).toEqual(['POST']);
      expect(spec.api.enabled).toBe(false);
      expect(spec.apiCapture).toMatchObject({
        enabled: true,
        methods: ['POST'],
        maxRequests: 1,
        sameOriginOnly: true,
        exactRawBody: true,
        requiresSeparateUserAttestation: true
      });
    }
  });
});

describe('expanded ATS adapter registry fixtures', () => {
  it('registers every ATS in the supported application platform catalogue', () => {
    for (const fixture of fixtures) {
      expect(APPLICATION_ADAPTER_IDS).toContain(fixture.id);
      expect(APPLICATION_ADAPTER_REGISTRY[fixture.id].capabilities).toContain('open');
      expect(getApplicationAdapterFieldSelector(fixture.id)).toContain('form');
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
    expect(isApplicationAdapterHost('jobs.example.com', 'custom')).toBe(true);
    expect(isApplicationAdapterHost('jobs.lever.co', 'custom')).toBe(false);
    expect(isApplicationAdapterHost('linkedin.com', 'custom')).toBe(false);
  });
});
