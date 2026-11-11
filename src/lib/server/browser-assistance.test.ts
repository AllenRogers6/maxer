import { describe, expect, it } from 'vitest';
import { classifyConfirmedProfileField, confirmedProfileFieldValue, isPermittedBrowserRequestUrl, resolveSupportedApplicationUrl } from './browser-assistance.js';

describe('supported browser-assistance URLs', () => {
  it('accepts direct Greenhouse application pages', () => {
    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme/jobs/12345?gh_src=source#apply', 'greenhouse')).toEqual({
      provider: 'greenhouse',
      url: 'https://boards.greenhouse.io/acme/jobs/12345?gh_src=source',
      host: 'boards.greenhouse.io'
    });
  });

  it('accepts direct Lever application pages', () => {
    expect(resolveSupportedApplicationUrl('https://jobs.lever.co/acme/7d1f6a5e-1a2b-4c3d-8e9f-123456789abc', 'lever')).toMatchObject({
      provider: 'lever',
      host: 'jobs.lever.co'
    });
  });

  it('rejects unsupported, mismatched, non-HTTPS, and malformed destinations', () => {
    for (const value of [
      'http://boards.greenhouse.io/acme/jobs/12345',
      'https://boards.greenhouse.io.attacker.example/acme/jobs/12345',
      'https://boards.greenhouse.io:8443/acme/jobs/12345',
      'https://user:pass@boards.greenhouse.io/acme/jobs/12345',
      'https://example.com/acme/jobs/12345',
      'not a URL'
    ]) {
      expect(resolveSupportedApplicationUrl(value, null)).toBeNull();
    }

    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme/jobs/12345', 'lever')).toBeNull();
    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme')).toBeNull();
    expect(resolveSupportedApplicationUrl('https://jobs.lever.co/acme')).toBeNull();
  });

  it('limits browser requests to the selected provider and supported challenge resources', () => {
    expect(isPermittedBrowserRequestUrl('https://boards.greenhouse.io/acme/jobs/12345', 'greenhouse')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://www.google.com/recaptcha/api.js', 'greenhouse')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://jobs.lever.co/acme/role', 'lever')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://example.com/script.js', 'lever')).toBe(false);
    expect(isPermittedBrowserRequestUrl('http://127.0.0.1:4173/api', 'greenhouse')).toBe(false);
    expect(isPermittedBrowserRequestUrl('https://boards.greenhouse.io:8443/acme/jobs/12345', 'greenhouse')).toBe(false);
  });
});

describe('confirmed-profile autofill field selection', () => {
  const field = (overrides: Partial<Parameters<typeof classifyConfirmedProfileField>[0]>) => ({
    tagName: 'input',
    type: 'text',
    ...overrides
  });

  it('recognizes standard contact and location fields', () => {
    expect(classifyConfirmedProfileField(field({ name: 'firstName' }))).toBe('firstName');
    expect(classifyConfirmedProfileField(field({ name: 'name' }))).toBe('fullName');
    expect(classifyConfirmedProfileField(field({ autocomplete: 'family-name' }))).toBe('lastName');
    expect(classifyConfirmedProfileField(field({ type: 'email' }))).toBe('email');
    expect(classifyConfirmedProfileField(field({ type: 'tel' }))).toBe('phone');
    expect(classifyConfirmedProfileField(field({ label: 'City' }))).toBe('city');
    expect(classifyConfirmedProfileField(field({ autocomplete: 'address-level1' }))).toBe('state');
    expect(classifyConfirmedProfileField(field({ label: 'ZIP code' }))).toBe('postalCode');
    expect(classifyConfirmedProfileField(field({ label: 'Location' }))).toBe('location');
  });

  it('never selects screening, legal, demographic, salary, emergency, or file fields', () => {
    for (const label of [
      'Are you legally authorized to work in the United States?',
      'Will you now or in the future require visa sponsorship?',
      'Gender',
      'Race and ethnicity',
      'Veteran status',
      'Disability status',
      'Desired salary',
      'Emergency phone',
      'Company name',
      'Employer name',
      'Are you eligible to work in the United States?',
      'Current employer',
      'Upload resume'
    ]) {
      expect(classifyConfirmedProfileField(field({ label, type: 'text' }))).toBeNull();
    }
    expect(classifyConfirmedProfileField(field({ type: 'email', label: 'Are you legally authorized to work?' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ type: 'email', label: 'Are you eligible to work in the United States?' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ type: 'file', name: 'resume' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ tagName: 'select', name: 'city' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ name: 'workAuthorization', autocomplete: 'off' }))).toBeNull();
  });

  it('derives only values explicitly present in the confirmed profile', () => {
    const profile = {
      fullName: 'Morgan Lee',
      email: 'morgan.lee@example.com',
      phone: '(612) 555-0133',
      location: 'Minneapolis, MN 55401',
      summary: '',
      skills: '',
      experience: '',
      education: '',
      certifications: ''
    };
    expect(confirmedProfileFieldValue('firstName', profile)).toBe('Morgan');
    expect(confirmedProfileFieldValue('lastName', profile)).toBe('Lee');
    expect(confirmedProfileFieldValue('city', profile)).toBe('Minneapolis');
    expect(confirmedProfileFieldValue('state', profile)).toBe('MN');
    expect(confirmedProfileFieldValue('postalCode', profile)).toBe('55401');
  });
});
