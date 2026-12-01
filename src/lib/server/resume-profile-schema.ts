import { z } from 'zod';

export const resumeProfileSchema = z.object({
  fullName: z.string().trim().max(90),
  email: z.string().trim().max(254).refine((value) => value === '' || z.email().safeParse(value).success),
  phone: z.string().trim().max(40),
  phoneCountry: z.string().trim().max(100).default(''),
  firstName: z.string().trim().max(90).default(''),
  middleName: z.string().trim().max(90).default(''),
  middleInitial: z.string().trim().max(5).default(''),
  lastName: z.string().trim().max(90).default(''),
  nameSuffix: z.string().trim().max(20).default(''),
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
  languages: z.string().trim().max(3000).default(''),
  applicationSource: z.string().trim().max(120).default('')
}).strict();

export const confirmedResumeProfileSchema = resumeProfileSchema.extend({
  fullName: z.string().trim().min(1).max(90)
});
