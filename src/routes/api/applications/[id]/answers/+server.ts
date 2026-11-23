import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listApplicationAnswerDrafts, saveApplicationAnswerDraft } from '#lib/server/application-automation.js';
import { getDatabase } from '#lib/server/db/index.js';
import { classifyConfirmedProfileField, getApplicationBrowserQuestions, parseConfirmedProfileName } from '#lib/server/browser-assistance.js';
import { normalizeApplicationAnswerOption, normalizeApplicationCountryOption, shouldPersistConfirmedCountryOptionValue } from '#lib/server/browser-assistance-questions.js';
import { getReusableApplicationQuestionKey } from '#lib/server/application-question-intents.js';
import { getConfirmedResumeProfile, updateConfirmedResumeProfile } from '#lib/server/resumes.js';
import type { RequestHandler } from './$types.js';

const profileQuestionFieldSchema = z.enum([
  'fullName', 'firstName', 'middleName', 'middleInitial', 'lastName', 'nameSuffix',
  'email', 'phone', 'phoneCountry', 'location', 'city', 'cityState', 'state', 'postalCode',
  'country', 'applicationSource'
]);

const inputSchema = z.object({
  questionKey: z.string().min(1).max(160),
  answer: z.string().max(10000),
  reviewed: z.boolean(),
  prompt: z.string().trim().max(400).optional(),
  profileField: profileQuestionFieldSchema.optional()
}).strict();

function saveMissingProfileField(field: z.infer<typeof profileQuestionFieldSchema>, answer: string): boolean {
  const value = answer.trim();
  if (!value) throw new Error('Enter a value before saving this profile field.');
  const profile = getConfirmedResumeProfile();
  if (!profile) throw new Error('Confirm a resume profile before saving contact or location details.');

  const parsedNameParts = parseConfirmedProfileName(profile.fullName);
  const storedNameParts = {
    firstName: profile.firstName?.trim() ?? '',
    middleName: profile.middleName?.trim() ?? '',
    middleInitial: profile.middleInitial?.trim() ?? '',
    lastName: profile.lastName?.trim() ?? '',
    suffix: profile.nameSuffix?.trim() ?? ''
  };
  const hasStoredNameParts = [
    profile.firstName, profile.middleName, profile.middleInitial, profile.lastName, profile.nameSuffix
  ].some((part) => part !== undefined);
  const storedFullName = [storedNameParts.firstName, storedNameParts.middleName || storedNameParts.middleInitial, storedNameParts.lastName, storedNameParts.suffix]
    .filter(Boolean).join(' ');
  const useStoredNameParts = hasStoredNameParts &&
    (!profile.fullName.trim() || storedFullName === profile.fullName.trim());
  const nameParts = useStoredNameParts ? storedNameParts : parsedNameParts;
  if (hasStoredNameParts && !useStoredNameParts) {
    profile.firstName = parsedNameParts.firstName;
    profile.middleName = parsedNameParts.middleName;
    profile.middleInitial = parsedNameParts.middleInitial;
    profile.lastName = parsedNameParts.lastName;
    profile.nameSuffix = parsedNameParts.suffix;
  }
  const existing = field === 'fullName' ? profile.fullName
    : field === 'firstName' ? nameParts.firstName
      : field === 'middleName' ? nameParts.middleName
        : field === 'middleInitial' ? nameParts.middleInitial
          : field === 'lastName' ? nameParts.lastName
            : field === 'nameSuffix' ? nameParts.suffix
              : field === 'email' ? profile.email
                : field === 'phone' ? profile.phone
                  : field === 'phoneCountry' ? profile.phoneCountry ?? ''
                    : field === 'location' ? profile.location
                      : field === 'city' ? profile.city ?? ''
                        : field === 'cityState' ? [profile.city, profile.state].filter(Boolean).join(', ')
                          : field === 'state' ? profile.state ?? ''
                            : field === 'postalCode' ? profile.postalCode ?? ''
                            : field === 'country' ? profile.country ?? ''
                              : profile.applicationSource ?? '';
  const matchesExisting = !existing.trim()
    ? false
    : field === 'country' || field === 'phoneCountry'
      ? normalizeApplicationCountryOption(existing) === normalizeApplicationCountryOption(value)
      : field === 'phone'
        ? existing.replace(/[^+\d]/g, '') === value.replace(/[^+\d]/g, '')
        : normalizeApplicationAnswerOption(existing) === normalizeApplicationAnswerOption(value);
  if (matchesExisting && !(field === 'country' && shouldPersistConfirmedCountryOptionValue(existing, value))) return false;

  if (['firstName', 'middleName', 'middleInitial', 'lastName', 'nameSuffix'].includes(field) &&
      profile.fullName.trim() && !nameParts.firstName && !nameParts.middleName && !nameParts.lastName && !nameParts.suffix) {
    throw new Error('Maxer could not safely split the existing full name. Correct the full-name field instead of replacing one part.');
  }

  const previousStructuredLocation = [profile.city, profile.state, profile.postalCode]
    .filter(Boolean).join(', ');
  const locationVariants = [
    previousStructuredLocation,
    profile.city ?? '',
    [profile.city, profile.state].filter(Boolean).join(', '),
    [profile.city, profile.postalCode].filter(Boolean).join(', ')
  ].filter(Boolean);
  const locationTracksStructuredFields = !profile.location.trim() ||
    locationVariants.some((candidate) =>
      normalizeApplicationAnswerOption(profile.location) === normalizeApplicationAnswerOption(candidate)
    );

  if (field === 'fullName') {
    profile.fullName = value;
    delete profile.firstName;
    delete profile.middleName;
    delete profile.middleInitial;
    delete profile.lastName;
    delete profile.nameSuffix;
  } else if (['firstName', 'middleName', 'middleInitial', 'lastName', 'nameSuffix'].includes(field)) {
    profile.firstName ??= nameParts.firstName;
    profile.middleName ??= nameParts.middleName;
    profile.middleInitial ??= nameParts.middleInitial;
    profile.lastName ??= nameParts.lastName;
    profile.nameSuffix ??= nameParts.suffix;
    switch (field) {
      case 'firstName': profile.firstName = value; break;
      case 'middleName':
        profile.middleName = value;
        profile.middleInitial = value.replace(/[^a-z]/gi, '').slice(0, 1);
        break;
      case 'middleInitial': {
        if (!/^[a-z]\.?$/i.test(value)) throw new Error('Enter one letter for the middle initial.');
        profile.middleInitial = value.replace(/[^a-z]/gi, '').toUpperCase();
        break;
      }
      case 'lastName': profile.lastName = value; break;
      case 'nameSuffix': profile.nameSuffix = value; break;
    }
    profile.fullName = [
      profile.firstName,
      profile.middleName?.trim() || profile.middleInitial,
      profile.lastName,
      profile.nameSuffix
    ].map((part) => part?.trim() ?? '').filter(Boolean).join(' ');
  } else {
    switch (field) {
      case 'email': profile.email = value; break;
      case 'phone': profile.phone = value; break;
      case 'phoneCountry': profile.phoneCountry = value; break;
      case 'location': profile.location = value; break;
      case 'city':
        profile.city = value;
        if (locationTracksStructuredFields) profile.location = [value, profile.state, profile.postalCode].filter(Boolean).join(', ');
        break;
      case 'cityState': {
        const parts = value.split(',').map((part) => part.trim()).filter(Boolean);
        if (parts.length !== 2 || parts.some((part) => part.length > 100)) {
          throw new Error('Enter the city and state as “City, State”.');
        }
        profile.city = parts[0]!;
        profile.state = parts[1]!;
        if (locationTracksStructuredFields) profile.location = [profile.city, profile.state, profile.postalCode].filter(Boolean).join(', ');
        break;
      }
      case 'state':
        profile.state = value;
        if (locationTracksStructuredFields) profile.location = [profile.city, value, profile.postalCode].filter(Boolean).join(', ');
        break;
      case 'postalCode':
        profile.postalCode = value;
        if (locationTracksStructuredFields) profile.location = [profile.city, profile.state, value].filter(Boolean).join(', ');
        break;
      case 'country': profile.country = value; break;
      case 'applicationSource': profile.applicationSource = value; break;
    }
  }

  updateConfirmedResumeProfile(profile);
  return true;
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
    const liveQuestion = (await getApplicationBrowserQuestions(params.id))
      .find((question) => question.id === parsed.data.questionKey);
    if (!liveQuestion) {
      return json({ error: 'The employer question changed or is no longer unanswered. Rescan the current form before saving.' }, { status: 409 });
    }
    if (liveQuestion.manualOnly === 'voluntary-disclosure') {
      return json({ error: 'Voluntary self-identification responses must be completed directly on the employer form. Maxer does not save or reuse them.' }, { status: 400 });
    }
    if (prompt && liveQuestion.prompt !== prompt) {
      return json({ error: 'The employer question changed after it was reviewed. Rescan the form and confirm the updated field before saving.' }, { status: 409 });
    }
    if (parsed.data.profileField) {
      if (!parsed.data.reviewed) return json({ error: 'Confirm that this profile value is accurate before saving it.' }, { status: 400 });
      if (!parsed.data.prompt) return json({ error: 'The profile field prompt is missing. Rescan the employer form and try again.' }, { status: 400 });
      if (liveQuestion.profileField !== parsed.data.profileField) {
        return json({ error: 'The employer field changed after it was reviewed. Rescan the form and confirm the updated field before saving.' }, { status: 409 });
      }
      const changed = saveMissingProfileField(parsed.data.profileField, parsed.data.answer);
      return json({ ok: true, profileFieldSaved: true, profileFieldChanged: changed });
    }
    if (liveQuestion.profileField) {
      return json({ error: 'This is a confirmed profile field. Save it to your profile instead of the screening-answer vault.' }, { status: 400 });
    }
    const reusableQuestionKey = prompt
      ? getReusableApplicationQuestionKey(prompt, application.employerName)
      : null;
    saveApplicationAnswerDraft(
      params.id,
      parsed.data.questionKey,
      parsed.data.answer,
      parsed.data.reviewed,
      Boolean(prompt) && Boolean(reusableQuestionKey),
      reusableQuestionKey ?? undefined
    );
    if (parsed.data.reviewed) {
      const profileField = prompt
        ? classifyConfirmedProfileField({ tagName: 'input', type: 'text', label: prompt })
        : null;
      if (profileField && ['fullName', 'firstName', 'middleName', 'middleInitial', 'lastName', 'nameSuffix', 'email', 'phone', 'phoneCountry', 'location', 'city', 'cityState', 'state', 'postalCode', 'country', 'applicationSource'].includes(profileField)) {
        saveMissingProfileField(profileField as z.infer<typeof profileQuestionFieldSchema>, parsed.data.answer);
      }
    }
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Answer draft could not be saved.' }, { status: parsed.data.profileField ? 409 : 423 });
  }
};
