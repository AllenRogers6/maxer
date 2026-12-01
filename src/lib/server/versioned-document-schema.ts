import { z } from 'zod';

export function createVersionedDocumentUpdateSchema<T extends z.ZodType>(contentSchema: T) {
  return z.object({
    content: contentSchema,
    status: z.enum(['draft', 'confirmed']),
    expectedVersion: z.number().int().positive(),
    reviewed: z.boolean().optional(),
    changeNote: z.string().trim().max(200).optional()
  }).strict();
}
