export interface ApplicationConfirmationEmailMatchInput {
  subject: string;
  text: string;
  html: string;
  employerName: string;
  jobTitle: string;
  startedAt: string;
  messageDate: string;
}

export interface ApplicationConfirmationEmailMatch {
  matchedSignals: string[];
}

const STOP_WORDS = new Set([
  'a','an','and','at','by','for','from','in','of','on','or','the','to','with',
  'application','applicant','candidate','careers','career','employment','position',
  'role','job','team','inc','llc','ltd','limited','corp','corporation','company',
  'group','services','service','international','usa','us'
]);

function normalizedWords(value: string): string[] {
  return value.normalize('NFKC').toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function distinctiveTokens(value: string): string[] {
  return [...new Set(normalizedWords(value).filter((word) =>
    !STOP_WORDS.has(word) && (word.length >= 4 || /^\d?[a-z]{2,3}$/.test(word))
  ))].slice(0, 12);
}

function searchableMessage(input: Pick<ApplicationConfirmationEmailMatchInput, 'subject' | 'text' | 'html'>): string {
  const htmlText = input.html
    .replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]{0,200}>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
  return [input.subject, input.text, htmlText].join(' ').replace(/\s+/g, ' ').slice(0, 30_000);
}

export function matchApplicationConfirmationEmail(
  input: ApplicationConfirmationEmailMatchInput
): ApplicationConfirmationEmailMatch | null {
  if (!input.subject || !input.employerName || !input.jobTitle ||
      input.subject.length > 1000 || input.text.length > 30_000 || input.html.length > 30_000) return null;
  const submittedAt = Date.parse(input.startedAt);
  const receivedAt = Date.parse(input.messageDate);
  if (!Number.isFinite(submittedAt) || !Number.isFinite(receivedAt) ||
      receivedAt < submittedAt - 2 * 60_000 ||
      receivedAt > submittedAt + 14 * 24 * 60 * 60_000) return null;

  const message = searchableMessage(input);
  const compact = message.toLowerCase();
  const confirmationPattern =
    /\b(?:we(?:'|’)re|we are) (?:confirming|writing to confirm) (?:that )?(?:we )?received\b.{0,100}\bapplication\b|\bthank you for (?:applying|your application)\b|\b(?:your )?application (?:has been|was|is) (?:successfully )?(?:submitted|received)\b|\bapplication (?:submission )?confirmation\b|\bconfirmation of (?:your )?application\b|\bwe have received (?:your )?application\b/i;
  if (!confirmationPattern.test(compact)) return null;

  const employerTokens = distinctiveTokens(input.employerName);
  const titleTokens = distinctiveTokens(input.jobTitle);
  if (!employerTokens.length || !titleTokens.length) return null;
  const messageTokens = new Set(normalizedWords(message));
  const employerMatches = employerTokens.filter((token) => messageTokens.has(token));
  const titleMatches = titleTokens.filter((token) => messageTokens.has(token));
  const employerThreshold = employerTokens.length === 1 ? 1 : Math.min(2, employerTokens.length);
  const titleThreshold = titleTokens.length === 1 ? 1 : Math.min(2, titleTokens.length);
  if (employerMatches.length < employerThreshold || titleMatches.length < titleThreshold) return null;

  return {
    matchedSignals: [
      'explicit_application_confirmation_phrase',
      'employer_name_match',
      'job_title_match',
      'message_received_after_submission'
    ]
  };
}
