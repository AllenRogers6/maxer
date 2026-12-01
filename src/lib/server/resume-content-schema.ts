import { z } from 'zod';

// Shared, normalized fields used by export, saved-document, and tailoring contracts.
// Caller-specific names, target requirements, email validation, and payload limits remain local.
export const resumeContentFields = {
  phone: z.string().trim().max(40),
  location: z.string().trim().max(100),
  summary: z.string().trim().max(5000),
  skills: z.string().trim().max(5000),
  experience: z.string().trim().max(12000),
  education: z.string().trim().max(8000),
  certifications: z.string().trim().max(8000),
  city: z.string().trim().max(100).default(''),
  state: z.string().trim().max(100).default(''),
  postalCode: z.string().trim().max(24).default(''),
  country: z.string().trim().max(100).default(''),
  linkedinUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).default(''),
  portfolioUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).default(''),
  githubUrl: z.string().trim().max(2048).refine((value) => value === '' || /^https:\/\//i.test(value)).default(''),
  otherLinks: z.string().trim().max(5000).default(''),
  projects: z.string().trim().max(12000).default(''),
  volunteerExperience: z.string().trim().max(8000).default(''),
  awards: z.string().trim().max(5000).default(''),
  languages: z.string().trim().max(3000).default('')
};
