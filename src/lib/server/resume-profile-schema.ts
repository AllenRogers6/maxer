import { z } from 'zod';
import { resumeContentFields } from './resume-content-schema.js';

export const resumeProfileSchema = z.object({
  fullName: z.string().trim().max(90),
  firstName: z.string().trim().max(90).default(''),
  middleName: z.string().trim().max(90).default(''),
  middleInitial: z.string().trim().max(5).default(''),
  lastName: z.string().trim().max(90).default(''),
  nameSuffix: z.string().trim().max(40).default(''),
  phoneCountry: z.string().trim().max(3).default(''),
  email: z.string().trim().max(254).refine((value) => value === '' || z.email().safeParse(value).success),
  ...resumeContentFields,
  applicationSource: z.string().trim().max(120).default('')
}).strict();

export const confirmedResumeProfileSchema = resumeProfileSchema.extend({
  fullName: z.string().trim().min(1).max(90)
});

export function extractReviewedResumeProfilePayload(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body) ||
      !('reviewed' in body) || body.reviewed !== true) return null;
  return Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'reviewed'));
}
