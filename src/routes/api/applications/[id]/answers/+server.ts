import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listApplicationAnswerDrafts, saveApplicationAnswerDraft } from '#lib/server/application-automation.js';
import { getDatabase } from '#lib/server/db/index.js';
import { classifyConfirmedProfileField } from '#lib/server/browser-assistance.js';
import { getReusableApplicationQuestionKey, isEmployerScopedApplicationQuestion } from '#lib/server/application-question-intents.js';
import { getConfirmedResumeProfile, updateConfirmedResumeProfile } from '#lib/server/resumes.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  questionKey: z.string().min(1).max(160),
  answer: z.string().max(10000),
  reviewed: z.boolean(),
  prompt: z.string().trim().max(400).optional()
}).strict();

function saveMissingProfileField(prompt: string | undefined, answer: string): void {
  if (!prompt || !answer.trim()) return;
  const field = classifyConfirmedProfileField({ tagName: 'input', type: 'text', label: prompt });
  if (!field) return;
  const profile = getConfirmedResumeProfile();
  if (!profile) return;
  const value = answer.trim();
  let changed = false;
  switch (field) {
    case 'phone':
      if (!(profile.phone ?? '').trim()) { profile.phone = value; changed = true; }
      break;
    case 'location':
      if (!(profile.location ?? '').trim()) { profile.location = value; changed = true; }
      break;
    case 'city':
      if (!profile.city?.trim()) { profile.city = value; changed = true; }
      if (!profile.location.trim()) { profile.location = value; changed = true; }
      break;
    case 'cityState': {
      const [city, state] = value.split(',').map((part) => part.trim());
      if (!profile.city?.trim() && city) { profile.city = city; changed = true; }
      if (!profile.state?.trim() && state) { profile.state = state; changed = true; }
      if (!profile.location.trim()) { profile.location = value; changed = true; }
      break;
    }
    case 'state':
      if (!profile.state?.trim()) { profile.state = value; changed = true; }
      break;
    case 'postalCode':
      if (!profile.postalCode?.trim()) { profile.postalCode = value; changed = true; }
      break;
    case 'country':
      if (!profile.country?.trim()) { profile.country = value; changed = true; }
      break;
    case 'applicationSource':
      if (!profile.applicationSource?.trim()) { profile.applicationSource = value; changed = true; }
      break;
    default:
      break;
  }
  if (changed) updateConfirmedResumeProfile(profile);
}

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!getDatabase().sqlite.prepare('SELECT 1 FROM applications WHERE id = ?').get(params.id)) return json({ error: 'Application not found.' }, { status: 404 });
  try { return json({ drafts: listApplicationAnswerDrafts(params.id) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Unlock the vault to view saved answers.' }, { status: 423 }); }
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid answer draft.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid answer draft.' }, { status: 400 });
  const application = getDatabase().sqlite.prepare(
    'SELECT job_postings.employer_name AS employerName FROM applications JOIN job_postings ON job_postings.id = applications.job_posting_id WHERE applications.id = ?'
  ).get(params.id) as { employerName: string } | undefined;
  if (!application) return json({ error: 'Application not found.' }, { status: 404 });
  try {
    const prompt = parsed.data.prompt ?? '';
    const reusableQuestionKey = prompt
      ? getReusableApplicationQuestionKey(prompt, application.employerName)
      : null;
    const employerScoped = isEmployerScopedApplicationQuestion(prompt);
    saveApplicationAnswerDraft(
      params.id,
      parsed.data.questionKey,
      parsed.data.answer,
      parsed.data.reviewed,
      Boolean(prompt) && (!employerScoped || Boolean(reusableQuestionKey)),
      reusableQuestionKey ?? undefined
    );
    if (parsed.data.reviewed) saveMissingProfileField(parsed.data.prompt, parsed.data.answer);
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Answer draft could not be saved.' }, { status: 423 });
  }
};
