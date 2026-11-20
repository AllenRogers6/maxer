import { describe, expect, it } from 'vitest';
import { detectApplicationPlatform, normalizePublicHttpsUrl } from './application-platforms.js';

describe('multi-platform application URL support', () => {
  it('recognizes common ATS and job boards', () => {
    expect(detectApplicationPlatform('https://boards.greenhouse.io/acme/jobs/123').id).toBe('greenhouse');
    expect(detectApplicationPlatform('https://jobs.lever.co/acme/abc').id).toBe('lever');
    expect(detectApplicationPlatform('https://jobs.eu.lever.co/acme/abc').id).toBe('lever');
    expect(detectApplicationPlatform('https://jobs.ashbyhq.com/acme/abc').id).toBe('ashby');
    expect(detectApplicationPlatform('https://acme.wd5.myworkdayjobs.com/jobs').id).toBe('workday');
    expect(detectApplicationPlatform('https://careers-acme.icims.com/jobs/123').id).toBe('icims');
    expect(detectApplicationPlatform('https://jobs.smartrecruiters.com/Acme/123').id).toBe('smartrecruiters');
    expect(detectApplicationPlatform('https://jobs.smartrecruiters.com/Acme/123').id).toBe('smartrecruiters');
    expect(detectApplicationPlatform('https://www.indeed.com/viewjob?jk=123').id).toBe('indeed');
    expect(detectApplicationPlatform('https://www.linkedin.com/jobs/view/123').id).toBe('linkedin');
  });

  it('recognizes specialist and employer-hosted ATS pages', () => {
    expect(detectApplicationPlatform('https://acme.applytojob.com/apply/abc').id).toBe('jazzhr');
    expect(detectApplicationPlatform('https://acme.teamtailor.com/jobs/123').id).toBe('teamtailor');
    expect(detectApplicationPlatform('https://careers.acme.com/jobs?gh_jid=12345').id).toBe('greenhouse-custom');
    expect(detectApplicationPlatform('https://my.greenhouse.io/onboarding/submit').id).toBe('my-greenhouse');
  });

  it('identifies unlisted employer portals as custom career destinations', () => {
    expect(detectApplicationPlatform('https://careers.small-company.jobs/role').id).toBe('custom');
    expect(detectApplicationPlatform('https://careers.small-company.jobs/role').category).toBe('Career portal');
  });

  it('normalizes safe HTTPS URLs and blocks unsafe destinations', () => {
    expect(normalizePublicHttpsUrl('https://careers.example.com/role#apply')).toBe('https://careers.example.com/role');
    for (const value of [
      'http://careers.example.com',
      'https://localhost/apply',
      'https://127.0.0.1/apply',
      'https://10.0.0.1/apply',
      'https://careers.example.local/apply',
      'https://user:pass@careers.example.com/apply',
      'https://careers.example.com:8443/apply',
      'not a URL'
    ]) expect(normalizePublicHttpsUrl(value)).toBeNull();
  });
});
