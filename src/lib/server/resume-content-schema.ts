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


export const resumeBuilderContentSchema = z.object({
  fullName: z.string().trim().min(1).max(90),
  email: z.string().trim().max(254),
  targetTitle: z.string().trim().max(250),
  targetEmployer: z.string().trim().max(250),
  ...resumeContentFields
}).strict();

export function createResumeBuilderSectionsSchema(maxSections: number) {
  return z.array(z.object({
    id: z.string().regex(/^(summary|skills|experience|education|certifications|projects|volunteer|awards|languages|links|custom-[a-z0-9-]{1,40})$/),
    title: z.string().trim().min(1).max(80),
    visible: z.boolean(),
    content: z.string().max(10000).optional()
  }).strict()).max(maxSections).superRefine((sections, context) => {
    const seen = new Set<string>();
    sections.forEach((section, index) => {
      if (seen.has(section.id)) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'id'], message: 'Resume section identifiers must be unique.' });
      }
      seen.add(section.id);
      if (!section.id.startsWith('custom-') && section.content !== undefined) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'content'], message: 'Only custom sections accept custom content.' });
      }
    });
  });
}
