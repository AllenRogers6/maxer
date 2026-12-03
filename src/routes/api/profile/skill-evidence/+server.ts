import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import {
  listProfileSkillEvidence,
  ProfileSkillEvidenceError,
  saveProfileSkillEvidence
} from '#lib/server/profile-skill-evidence.js';

const schema = z.object({
  skillEntryId: z.string().regex(/^[a-f0-9]{64}$/i),
  proficiencyLevel: z.enum(['foundational', 'working', 'proficient', 'advanced']).nullable(),
  evidenceEntryIds: z.array(z.string().regex(/^[a-f0-9]{64}$/i)).max(12),
  reviewed: z.literal(true)
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json(listProfileSkillEvidence(), { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return json({ error: 'Profile skill evidence could not be loaded.' }, { status: 500 });
  }
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a confirmed skill, a supported proficiency level, and valid evidence records.' }, { status: 400 });
  try {
    return json({
      skill: saveProfileSkillEvidence(parsed.data),
      ...listProfileSkillEvidence()
    }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    const status = cause instanceof ProfileSkillEvidenceError ? cause.status : 500;
    return json({
      error: cause instanceof Error ? cause.message : 'Profile skill evidence could not be saved.'
    }, { status });
  }
};
