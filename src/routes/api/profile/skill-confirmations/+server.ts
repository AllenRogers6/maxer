import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { confirmRepeatedUnknownSkill, listRepeatedUnknownSkills, ResumePreparationError } from '#lib/server/resume-preparation.js';

const schema = z.object({ skill: z.string().trim().min(2).max(100) }).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ suggestions: listRepeatedUnknownSkills() }, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a suggested skill to confirm.' }, { status: 400 });
  try {
    return json({ confirmation: confirmRepeatedUnknownSkill(parsed.data.skill), suggestions: listRepeatedUnknownSkills() }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    const status = cause instanceof ResumePreparationError ? cause.status : 500;
    return json({ error: cause instanceof Error ? cause.message : 'Skill confirmation failed.' }, { status });
  }
};
