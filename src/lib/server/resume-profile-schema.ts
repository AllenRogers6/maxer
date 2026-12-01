import { z } from 'zod';
import { resumeContentFields } from './resume-content-schema.js';

export const resumeProfileSchema = z.object({
  fullName: z.string().trim().max(90),
  email: z.string().trim().max(254).refine((value) => value === '' || z.email().safeParse(value).success),
  ...resumeContentFields,
  applicationSource: z.string().trim().max(120).default('')
}).strict();

export const confirmedResumeProfileSchema = resumeProfileSchema.extend({
  fullName: z.string().trim().min(1).max(90)
});
