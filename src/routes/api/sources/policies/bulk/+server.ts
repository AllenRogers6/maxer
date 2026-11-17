import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { SOURCE_PERMISSION_BASES } from '#lib/server/source-adapter.js';
import { approveSourcePoliciesInBulk } from '#lib/server/employer-board-policy-bulk.js';
import type { RequestHandler } from './$types.js';

const httpsUrl = z.string().url().max(2048).refine((value) => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; }
});
const schema = z.object({
  confirmOwnerReview: z.literal(true),
  entries: z.array(z.object({
    sourceId: z.string().uuid(),
    evidenceUrl: httpsUrl,
    termsUrl: httpsUrl.nullable().optional(),
    permissionBasis: z.enum(SOURCE_PERMISSION_BASES),
    reviewNotes: z.string().trim().max(4000).nullable().optional(),
    approvalDays: z.number().int().min(1).max(730).optional(),
    requestsPerMinute: z.number().int().min(1).max(120).optional(),
    maxPages: z.number().int().min(1).max(100).optional()
  }).strict()).min(1).max(25)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide 1–25 sources with individual HTTPS evidence and explicitly confirm owner review.' }, { status: 400 });
  const entries = parsed.data.entries.map((entry) => ({
    sourceId: entry.sourceId,
    evidenceUrl: entry.evidenceUrl,
    permissionBasis: entry.permissionBasis,
    ...(entry.termsUrl !== undefined ? { termsUrl: entry.termsUrl } : {}),
    ...(entry.reviewNotes !== undefined ? { reviewNotes: entry.reviewNotes } : {}),
    ...(entry.approvalDays !== undefined ? { approvalDays: entry.approvalDays } : {}),
    ...(entry.requestsPerMinute !== undefined ? { requestsPerMinute: entry.requestsPerMinute } : {}),
    ...(entry.maxPages !== undefined ? { maxPages: entry.maxPages } : {})
  }));
  const result = approveSourcePoliciesInBulk(entries);
  return json({ ok: result.approved > 0, ...result }, { status: result.approved > 0 ? 200 : 422 });
};
