import { describe, expect, it } from 'vitest';
import { confirmedResumeProfileSchema, resumeProfileSchema } from './resume-profile-schema.js';

const validProfile = {
  fullName: 'Jordan Taylor',
  email: 'jordan@example.com',
  phone: '',
  location: '',
  summary: '',
  skills: '',
  experience: '',
  education: '',
  certifications: ''
};

describe('resume profile confirmation schema', () => {
  it('shares field validation while requiring a name for a confirmed profile', () => {
    expect(resumeProfileSchema.safeParse({ ...validProfile, fullName: '' }).success).toBe(true);
    expect(confirmedResumeProfileSchema.safeParse({ ...validProfile, fullName: '' }).success).toBe(false);
    expect(confirmedResumeProfileSchema.safeParse(validProfile).success).toBe(true);
  });

  it('rejects malformed email addresses and non-HTTPS profile links', () => {
    expect(resumeProfileSchema.safeParse({ ...validProfile, email: 'not-an-email' }).success).toBe(false);
    expect(resumeProfileSchema.safeParse({ ...validProfile, linkedinUrl: 'http://example.com' }).success).toBe(false);
  });

  it('rejects unknown keys and enforces the original field length bounds', () => {
    expect(resumeProfileSchema.safeParse({ ...validProfile, unexpected: true }).success).toBe(false);
    expect(resumeProfileSchema.safeParse({ ...validProfile, phone: 'x'.repeat(41) }).success).toBe(false);
  });
});
