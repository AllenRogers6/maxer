export type ApplicationQuestionIntent =
  | 'prior_employee'
  | 'work_authorized'
  | 'work_authorization_negated'
  | 'needs_sponsorship'
  | 'does_not_need_sponsorship'
  | 'unknown';

function normalizeApplicationQuestionPrompt(prompt: string): string {
  return prompt.normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\\s+/g, ' ');
}

export function classifyApplicationQuestionIntent(prompt: string): ApplicationQuestionIntent {
  const text = normalizeApplicationQuestionPrompt(prompt);
  if (!text || text.length > 600) return 'unknown';

  const priorEmployee =
    /\\b(?:ever|previously|formerly|before)\\b.{0,100}\\b(?:employ(?:ed|ment)|work(?:ed|ing)?|employee|staff|team member)\\b/.test(text) ||
    /\\b(?:prior|previous|former)\\s+(?:employee|employment|staff member)\\b/.test(text) ||
    /\\b(?:employed by|worked for|worked at)\\b.{0,100}\\b(?:company|employer|organization|organisation|us|our)\\b/.test(text);
  if (priorEmployee) return 'prior_employee';

  const authorizationPositive = /\\b(?:authorized|authorised|eligible|legally permitted)\\b.{0,100}\\b(?:work|employment)\\b/.test(text) ||
    /\\b(?:work|employment)\\b.{0,100}\\b(?:authorized|authorised|eligible)\\b/.test(text);
  const authorizationNegative = /\\b(?:not|never|ineligible|unauthorized|unauthorised)\\b.{0,45}\\b(?:authorized|authorised|eligible)\\b/.test(text) ||
    /\\b(?:authorized|authorised|eligible)\\b.{0,45}\\b(?:not|never)\\b/.test(text);
  const sponsorshipPositive = /\\b(?:need|require|requires|requiring|necessitate)\\b.{0,70}\\b(?:sponsor(?:ship)?|visa|work permit)\\b/.test(text) ||
    /\\b(?:sponsor(?:ship)?|visa|work permit)\\b.{0,70}\\b(?:need|require)\\b/.test(text);
  const sponsorshipNegative = /\\b(?:do not|don't|does not|doesn't|will not|won't|never)\\b.{0,55}\\b(?:need|require)\\b.{0,70}\\b(?:sponsor(?:ship)?|visa|work permit)\\b/.test(text) ||
    /\\b(?:not|no)\\b.{0,35}\\b(?:need|require)\\b.{0,70}\\b(?:sponsor(?:ship)?|visa|work permit)\\b/.test(text);

  const intents: ApplicationQuestionIntent[] = [];
  if (authorizationPositive) intents.push(authorizationNegative ? 'work_authorization_negated' : 'work_authorized');
  if (sponsorshipPositive) intents.push(sponsorshipNegative ? 'does_not_need_sponsorship' : 'needs_sponsorship');
  return intents.length === 1 ? intents[0]! : 'unknown';
}

export function isEmployerScopedApplicationQuestion(prompt: string): boolean {
  return classifyApplicationQuestionIntent(prompt) === 'prior_employee';
}
