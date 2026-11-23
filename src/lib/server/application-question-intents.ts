import { createHash } from 'node:crypto';

export type ApplicationQuestionIntent =
  | 'prior_employee'
  | 'current_employer'
  | 'current_job_title'
  | 'work_authorized'
  | 'work_authorization_negated'
  | 'needs_sponsorship'
  | 'does_not_need_sponsorship'
  | 'unknown';

 
export type ReusableApplicationQuestionCategory =
  | 'prior_employee'
  | 'current_employer'
  | 'current_job_title'
  | 'work_authorization'
  | 'sponsorship'
  | 'remote_work'
  | 'anticipated_work_countries';

function normalizeApplicationQuestionPrompt(prompt: string): string {
  return prompt.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

export function classifyApplicationQuestionIntent(prompt: string): ApplicationQuestionIntent {
  const text = normalizeApplicationQuestionPrompt(prompt);
  if (!text || text.length > 600) return 'unknown';

  const priorEmployee =
    /\b(?:ever|previously|formerly|before)\b.{0,100}\b(?:employ(?:ed|ment)|work(?:ed|ing)?|employee|staff|team member)\b/.test(text) ||
    /\b(?:prior|previous|former)\s+(?:employee|employment|staff member)\b/.test(text) ||
    /\b(?:employed by|worked for|worked at)\b.{0,100}\b(?:company|employer|organization|organisation|us|our)\b/.test(text);
  if (priorEmployee) return 'prior_employee';

  if (/\\b(?:current|present|most recent|latest|last)\\b.{0,60}\\b(?:employer|company|organization|organisation)\\b/.test(text) ||
      /\\b(?:employer|company|organization|organisation)\\b.{0,60}\\b(?:current|present)\\b/.test(text)) {
    return 'current_employer';
  }
  if (/\\b(?:current|present|most recent|latest|last)\\b.{0,60}\\b(?:job title|position title|role title)\\b/.test(text) ||
      /\\b(?:job title|position title|role title)\\b.{0,60}\\b(?:current|present)\\b/.test(text)) {
    return 'current_job_title';
  }

  const authorizationPositive = /\b(?:authorized|authorised|eligible|legally permitted)\b.{0,100}\b(?:work|employment)\b/.test(text) ||
    /\b(?:work|employment)\b.{0,100}\b(?:authorized|authorised|eligible)\b/.test(text);
  const authorizationNegative = /\b(?:not|never|ineligible|unauthorized|unauthorised)\b.{0,45}\b(?:authorized|authorised|eligible)\b/.test(text) ||
    /\b(?:authorized|authorised|eligible)\b.{0,45}\b(?:not|never)\b/.test(text);
  const sponsorshipPositive = /\b(?:need|require|requires|requiring|necessitate)\b.{0,70}\b(?:sponsor(?:ship)?|visa|work permit)\b/.test(text) ||
    /\b(?:sponsor(?:ship)?|visa|work permit)\b.{0,70}\b(?:need|require)\b/.test(text);
  const sponsorshipNegative = /\b(?:do not|don't|does not|doesn't|will not|won't|never)\b.{0,55}\b(?:need|require)\b.{0,70}\b(?:sponsor(?:ship)?|visa|work permit)\b/.test(text) ||
    /\b(?:not|no)\b.{0,35}\b(?:need|require)\b.{0,70}\b(?:sponsor(?:ship)?|visa|work permit)\b/.test(text);

  const intents: ApplicationQuestionIntent[] = [];
  if (authorizationPositive) intents.push(authorizationNegative ? 'work_authorization_negated' : 'work_authorized');
  if (sponsorshipPositive) intents.push(sponsorshipNegative ? 'does_not_need_sponsorship' : 'needs_sponsorship');
  return intents.length === 1 ? intents[0]! : 'unknown';
}

export function isEmployerScopedApplicationQuestion(prompt: string): boolean {
  return ['prior_employee', 'current_employer', 'current_job_title'].includes(classifyApplicationQuestionIntent(prompt));
}

export function classifyReusableApplicationQuestionCategory(prompt: string): ReusableApplicationQuestionCategory | null {
  const intent = classifyApplicationQuestionIntent(prompt);
  if (intent === 'prior_employee' || intent === 'current_employer' || intent === 'current_job_title') return intent;
  if (intent === 'work_authorized' || intent === 'work_authorization_negated') return 'work_authorization';
  if (intent === 'needs_sponsorship' || intent === 'does_not_need_sponsorship') return 'sponsorship';

  const text = normalizeApplicationQuestionPrompt(prompt);
  if (!text || text.length > 600) return null;
  if (/\bcountr(?:y|ies)\b/.test(text) &&
      /\b(?:work|working|employment|role|position)\b/.test(text) &&
      /\b(?:anticipat|expect|plan|intend|where|which|location|select)\w*\b/.test(text)) {
    return 'anticipated_work_countries';
  }
  if (/\b(?:remote|remotely|work from home|working from home|work at home)\b/.test(text) &&
      /\b(?:work|working|role|position|location|arrangement)\b/.test(text)) {
    return 'remote_work';
  }
  return null;
}

export function getReusableApplicationQuestionKey(prompt: string, employerName = ''): string | null {
  const category = classifyReusableApplicationQuestionCategory(prompt);
  if (!category) return null;
  let scope = 'global';
  if (category === 'prior_employee' || category === 'current_employer' || category === 'current_job_title') {
    const employer = normalizeApplicationQuestionPrompt(employerName).replace(/\s+/g, '');
    if (!employer) return null;
    scope = 'employer:' + employer.slice(0, 160);
  }
  const digest = createHash('sha256')
    .update('maxer-application-profile-answer-v1:' + category + ':' + scope)
    .digest('hex')
    .slice(0, 20);
  return 'question-' + digest;
}
