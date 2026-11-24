import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { getConfirmedResumeProfile, updateConfirmedResumeProfile } from '#lib/server/resumes.js';
import { getLocalAiSearchInsights } from '#lib/server/local-ai-insights.js';
import { splitSkillList, normalizeMatchingText } from '#lib/server/resume-matching.js';

const schema = z.object({ skill: z.string().trim().min(2).max(100) }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a repeated skill requirement to confirm.' }, { status: 400 });
  const gap = getLocalAiSearchInsights().gaps.find((item) =>
    ['skill','skills','techStack'].includes(item.category) && item.savedJobCount >= 2 &&
    normalizeMatchingText(item.requirement) === normalizeMatchingText(parsed.data.skill)
  );
  if (!gap) return json({ error: 'This is no longer a repeated skill gap. Refresh insights and review the latest requirements.' }, { status: 409 });
  const profile = getConfirmedResumeProfile();
  if (!profile) return json({ error: 'Confirm your resume profile before adding skills.' }, { status: 409 });
  const existing = splitSkillList(profile.skills);
  if (existing.some((item) => normalizeMatchingText(item) === normalizeMatchingText(gap.requirement))) {
    return json({ ok: true, alreadyConfirmed: true });
  }
  updateConfirmedResumeProfile({ ...profile, skills: [...existing, gap.requirement].join('\n') });
  return json({ ok: true, confirmed: true, skill: gap.requirement });
};
