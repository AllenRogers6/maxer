import { z } from 'zod';

export const extensionJobImportItemSchema = z.object({
  url: z.string().trim().url().max(2048),
  title: z.string().trim().min(1).max(500),
  employerName: z.string().trim().min(1).max(200),
  locationText: z.string().trim().max(500).nullable().optional(),
  descriptionText: z.string().max(40000).nullable().optional()
}).strict();
