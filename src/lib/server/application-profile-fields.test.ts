import { describe, expect, it } from 'vitest';
import {
  JUNKIE_PROFILE_FIELD_IDS,
  PROFILE_FIELD_IDS,
  PROFILE_FIELD_REGISTRY
} from './application-profile-fields.js';

describe('shared application profile field registry', () => {
  it('contains every confirmed profile field in one canonical registry', () => {
    expect(PROFILE_FIELD_IDS).toHaveLength(42);
    expect(new Set(PROFILE_FIELD_IDS).size).toBe(PROFILE_FIELD_IDS.length);
    expect(PROFILE_FIELD_IDS).toContain('middleInitial');
    expect(PROFILE_FIELD_IDS).toContain('educationGpa');
  });

  it('explicitly limits Junkie profile autofill to approved core facts', () => {
    expect(JUNKIE_PROFILE_FIELD_IDS).toEqual([
      'fullName', 'firstName', 'middleName', 'lastName', 'email', 'phone',
      'city', 'state', 'postalCode', 'country', 'linkedinUrl', 'githubUrl', 'portfolioUrl'
    ]);
    expect(JUNKIE_PROFILE_FIELD_IDS.every((field) => PROFILE_FIELD_REGISTRY[field].junkie)).toBe(true);
    expect(PROFILE_FIELD_REGISTRY.employer.junkie).toBe(false);
    expect(PROFILE_FIELD_REGISTRY.educationGpa.junkie).toBe(false);
    expect(PROFILE_FIELD_REGISTRY.phoneExtension.junkie).toBe(false);
  });
});
