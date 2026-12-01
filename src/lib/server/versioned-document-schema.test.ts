import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createVersionedDocumentUpdateSchema } from './versioned-document-schema.js';

describe('versioned document update schema', () => {
  const schema = createVersionedDocumentUpdateSchema(z.object({
    body: z.string().trim().min(1)
  }).strict());

  it('applies the shared version envelope while retaining the caller content schema', () => {
    expect(schema.parse({
      content: { body: '  reviewed text  ' },
      status: 'confirmed',
      expectedVersion: 2,
      reviewed: true,
      changeNote: 'Updated after review'
    })).toEqual({
      content: { body: 'reviewed text' },
      status: 'confirmed',
      expectedVersion: 2,
      reviewed: true,
      changeNote: 'Updated after review'
    });
  });

  it('requires a positive expected version and rejects unknown update keys', () => {
    expect(schema.safeParse({ content: { body: 'text' }, status: 'draft', expectedVersion: 0 }).success).toBe(false);
    expect(schema.safeParse({ content: { body: 'text' }, status: 'draft', expectedVersion: 1, unexpected: true }).success).toBe(false);
  });
});
