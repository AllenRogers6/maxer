import { randomUUID } from 'node:crypto';
import { normalizePublicHttpsUrl } from '../application-platforms.js';
import { getBrowserDriver, type BrowserDriverSession, type BrowserPage, type BrowserProvider } from './browser-driver.js';
export type { BrowserProvider } from './browser-driver.js';
import { getDatabase } from './db/index.js';
import { getConnectedAccount } from './connected-accounts.js';
import { getConfirmedResumeProfile, getResumeDocument } from './resumes.js';
import { requireApplicationCapability } from './application-automation.js';
import { isVaultUnlocked, registerVaultLockHandler } from './vault.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';

export interface BrowserAssistanceSession {
  id: string;
  applicationId: string;
  accountId: string;
  provider: BrowserProvider;
  employerName: string;
  title: string;
  host: string;
  startedAt: string;
}

interface BrowserTarget extends Omit<BrowserAssistanceSession, 'accountId'> {
  url: string;
}

interface ActiveBrowserSession {
  details: BrowserAssistanceSession;
  driverSession: BrowserDriverSession;
  page: BrowserPage;
}

export class BrowserAssistanceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'BrowserAssistanceError';
  }
}

const PROVIDER_HOSTS: Record<BrowserProvider, Set<string>> = {
  greenhouse: new Set(['boards.greenhouse.io', 'job-boards.greenhouse.io']),
  lever: new Set(['jobs.lever.co'])
};

const AUXILIARY_HOSTS = new Set([
  'www.google.com',
  'www.gstatic.com',
  'www.recaptcha.net',
  'recaptcha.net',
  'www.hcaptcha.com',
  'hcaptcha.com'
]);


export type ConfirmedProfileField =
  | 'fullName'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'location'
  | 'city'
  | 'state'
  | 'postalCode';

export interface BrowserFormField {
  tagName: string;
  type: string;
  name?: string;
  id?: string;
  autocomplete?: string;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
}

const SENSITIVE_FIELD_SIGNAL = /\b(work authorization|authorized to work|eligible to work|eligibility|work permit|sponsorship|visa|citizenship|work email|business email|employer email|work phone|office phone|alternate email|secondary email|alternate phone|secondary phone|immigration|race|ethnicity|gender|sex|pronoun|disability|veteran|military|date of birth|birth date|age|social security|\bssn\b|criminal|background check|salary|compensation|desired pay|pay expectation|notice period|emergency|reference|current employer|previous employer|employer|company|organization|school|password|resume|cover letter|upload|legal|attestation|consent|privacy|demographic|accommodation)\b/i;

function fieldSignal(field: BrowserFormField): string {
  return [field.name, field.id, field.autocomplete, field.label, field.ariaLabel, field.placeholder]
    .filter(Boolean)
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._\[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function classifyConfirmedProfileField(field: BrowserFormField): ConfirmedProfileField | null {
  const tagName = field.tagName.toLowerCase();
  const type = field.type.toLowerCase();
  if (!['input', 'textarea'].includes(tagName)) return null;
  if (tagName === 'input' && !['text', 'email', 'tel'].includes(type)) return null;

  const signal = fieldSignal(field);
  const autocomplete = (field.autocomplete ?? '').toLowerCase().split(/\s+/);
  if (SENSITIVE_FIELD_SIGNAL.test(signal) || autocomplete.includes('off')) return null;

  if (autocomplete.includes('email') || type === 'email' || /\b(email|e mail)\b/.test(signal)) return 'email';
  if (autocomplete.includes('tel') || type === 'tel' || /\b(phone|telephone|mobile)\b/.test(signal)) return 'phone';

  if (autocomplete.includes('given-name') || /\b(first name|given name)\b/.test(signal)) return 'firstName';
  if (autocomplete.includes('family-name') || /\b(last name|family name|surname)\b/.test(signal)) return 'lastName';
  if (autocomplete.includes('name') || /\b(full name|applicant name|candidate name)\b/.test(signal)) return 'fullName';
  if (/\bname\b/.test(signal)) return 'fullName';

  if (autocomplete.includes('address-level2') || /\b(city|town)\b/.test(signal)) return 'city';
  if (autocomplete.includes('address-level1') || /\b(state|province)\b/.test(signal)) return 'state';
  if (autocomplete.includes('postal-code') || /\b(zip|postal code)\b/.test(signal)) return 'postalCode';
  if (/^(current )?location$/.test(signal)) return 'location';
  return null;
}

function profileLocationParts(profile: ExtractedResumeProfile): { city: string; state: string; postalCode: string } {
  const match = /^(.+?),\s*([A-Z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$/.exec(profile.location.trim());
  return {
    city: match?.[1]?.trim() ?? '',
    state: match?.[2] ?? '',
    postalCode: match?.[3] ?? ''
  };
}

export function confirmedProfileFieldValue(
  field: ConfirmedProfileField,
  profile: ExtractedResumeProfile
): string {
  const names = profile.fullName.trim().split(/\s+/).filter(Boolean);
  const location = profileLocationParts(profile);
  switch (field) {
    case 'fullName': return profile.fullName.trim();
    case 'firstName': return names[0] ?? '';
    case 'lastName': return names.length > 1 ? names[names.length - 1] ?? '' : '';
    case 'email': return profile.email.trim();
    case 'phone': return profile.phone.trim();
    case 'location': return profile.location.trim();
    case 'city': return location.city;
    case 'state': return location.state;
    case 'postalCode': return location.postalCode;
  }
}

let activeSession: ActiveBrowserSession | null = null;
let startingSession: Promise<BrowserAssistanceSession> | null = null;

registerVaultLockHandler(async () => {
  const current = activeSession;
  if (!current) return;
  try { await stopApplicationBrowserAssistance(current.details.applicationId); }
  catch { /* Driver cleanup still runs; vault lock remains mandatory. */ }
});

export function resolveSupportedApplicationUrl(
  value: string | null | undefined,
  sourceKind: string | null = null
): { provider: BrowserProvider; url: string; host: string } | null {
  if (!value || value.length > 2048) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname.endsWith('.')) return null;

  const provider = (Object.entries(PROVIDER_HOSTS) as Array<[BrowserProvider, Set<string>]>)
    .find(([, hosts]) => hosts.has(url.hostname.toLowerCase()))?.[0];

  if (!provider || (sourceKind !== null && sourceKind !== provider)) return null;

  const segments = url.pathname.split('/').filter(Boolean);
  if (provider === 'greenhouse') {
    const jobsIndex = segments.indexOf('jobs');
    if (jobsIndex < 1 || !segments[jobsIndex + 1]) return null;
  } else if (segments.length < 2) {
    return null;
  }

  url.hash = '';
  return { provider, url: url.toString(), host: url.hostname.toLowerCase() };
}

export function isPermittedBrowserRequestUrl(value: string, provider: BrowserProvider): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const hostname = url.hostname.toLowerCase();
  return PROVIDER_HOSTS[provider].has(hostname) || AUXILIARY_HOSTS.has(hostname);
}

function getBrowserTarget(applicationId: string): BrowserTarget | null {
  const row = getDatabase().sqlite.prepare(
    'SELECT a.id AS applicationId, j.title, j.employer_name AS employerName, ' +
    "COALESCE(NULLIF(a.browser_application_url, ''), NULLIF(r.apply_url, ''), NULLIF(r.source_url, ''), NULLIF(j.manual_url, '')) AS applicationUrl, " +
    'a.browser_application_url AS browserApplicationUrl, ' +
    's.kind AS sourceKind ' +
    'FROM applications a JOIN job_postings j ON j.id = a.job_posting_id ' +
    'LEFT JOIN job_source_records r ON r.id = (' +
      'SELECT id FROM job_source_records WHERE job_posting_id = j.id ' +
      'ORDER BY retrieved_at DESC, id DESC LIMIT 1) ' +
    'LEFT JOIN source_configurations s ON s.id = r.source_configuration_id ' +
    'WHERE a.id = ?'
  ).get(applicationId) as {
    applicationId: string;
    title: string;
    employerName: string;
    applicationUrl: string | null;
    browserApplicationUrl: string | null;
    sourceKind: string | null;
  } | undefined;

  if (!row) return null;
  const resolved = resolveSupportedApplicationUrl(row.applicationUrl, row.browserApplicationUrl ? null : row.sourceKind);
  if (!resolved) return null;

  return {
    id: '',
    applicationId: row.applicationId,
    provider: resolved.provider,
    employerName: row.employerName,
    title: row.title,
    host: resolved.host,
    startedAt: '',
    url: resolved.url
  };
}

export function getApplicationBrowserAssistanceState(applicationId: string): {
  supported: boolean;
  session: BrowserAssistanceSession | null;
  url: string | null;
} {
  const target = getBrowserTarget(applicationId);
  const session = activeSession?.details.applicationId === applicationId ? activeSession.details : null;
  return { supported: target !== null, session, url: target?.url ?? null };
}

export function setApplicationBrowserAssistanceUrl(applicationId: string, value: string): string {
  const normalized = normalizePublicHttpsUrl(value);
  if (!normalized) {
    throw new BrowserAssistanceError('Enter a public HTTPS application-page URL. Local, private, and non-HTTPS destinations are not allowed.', 400);
  }
  const resolved = resolveSupportedApplicationUrl(normalized, null);
  const savedUrl = resolved?.url ?? normalized;
  const result = getDatabase().sqlite.prepare(
    'UPDATE applications SET browser_application_url = ?, updated_at = ? WHERE id = ?'
  ).run(savedUrl, new Date().toISOString(), applicationId);
  if (result.changes === 0) throw new BrowserAssistanceError('Application was not found.', 404);
  return savedUrl;
}

export async function startApplicationBrowserAssistance(applicationId: string, accountId: string): Promise<BrowserAssistanceSession> {
  const target = getBrowserTarget(applicationId);
  if (!target) {
    throw new BrowserAssistanceError('Browser assistance currently supports verified Greenhouse and Lever application pages only.', 422);
  }
  const account = getConnectedAccount(accountId);
  if (!account || account.platformId !== target.provider) {
    throw new BrowserAssistanceError('Choose a saved account for the same destination platform.', 400);
  }
  if (!isVaultUnlocked()) {
    throw new BrowserAssistanceError('Unlock the credential vault before using an encrypted persistent browser profile.', 423);
  }

  if (activeSession) {
    if (!(await activeSession.driverSession.isConnected().catch(() => false))) {
      activeSession = null;
    } else if (activeSession.details.applicationId === applicationId && activeSession.details.accountId === accountId) {
      return activeSession.details;
    } else {
      throw new BrowserAssistanceError('Another assisted browser session is already open. Stop it before opening another application.', 409);
    }
  }

  if (startingSession) {
    throw new BrowserAssistanceError('A browser session is already starting. Try again after it opens.', 409);
  }

  const launch = (async (): Promise<BrowserAssistanceSession> => {
    const details: BrowserAssistanceSession = {
      id: randomUUID(),
      applicationId: target.applicationId,
      accountId,
      provider: target.provider,
      employerName: target.employerName,
      title: target.title,
      host: target.host,
      startedAt: new Date().toISOString()
    };

    try {
      const driverSession = await getBrowserDriver().start(details.id, target.url, target.provider, accountId);
      activeSession = { details, driverSession, page: driverSession.page };
      return details;
    } catch {
      if (activeSession?.details.id === details.id) activeSession = null;
      throw new BrowserAssistanceError(
        'A visible browser could not be started. Verify the selected driver, its runtime requirements, and an available graphical desktop.',
        503
      );
    }
  })();

  startingSession = launch;
  try {
    return await launch;
  } finally {
    if (startingSession === launch) startingSession = null;
  }
}



export type BrowserApplicationQuestionKind =
  | 'short-text'
  | 'long-text'
  | 'single-choice'
  | 'multi-select'
  | 'checkbox'
  | 'date'
  | 'number';

export interface BrowserApplicationQuestion {
  id: string;
  prompt: string;
  kind: BrowserApplicationQuestionKind;
  required: boolean;
  options: string[];
}

export interface BrowserQuestionControl extends BrowserFormField {
  required: boolean;
  labels: string[];
  groupLabel?: string;
  groupName?: string;
  optionLabel?: string;
  choices?: string[];
  multiple?: boolean;
}

function cleanQuestionText(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
}

function humanizeQuestionName(value: string | undefined): string {
  return cleanQuestionText(value?.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' '));
}

export function buildBrowserApplicationQuestions(
  controls: readonly BrowserQuestionControl[]
): BrowserApplicationQuestion[] {
  const grouped = new Map<string, {
    prompt: string;
    kind: BrowserApplicationQuestionKind;
    required: boolean;
    options: string[];
  }>();

  for (const [index, control] of controls.entries()) {
    const tagName = control.tagName.toLowerCase();
    const type = control.type.toLowerCase();
    if (!['input', 'textarea', 'select'].includes(tagName)) continue;
    if (tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type)) continue;
    if (classifyConfirmedProfileField(control)) continue;

    const isRadio = tagName === 'input' && type === 'radio';
    const isCheckbox = tagName === 'input' && type === 'checkbox';
    const isSelect = tagName === 'select';
    const isChoice = isRadio || isCheckbox;
    const prompt = cleanQuestionText(
      control.groupLabel ||
      control.ariaLabel ||
      (isChoice ? '' : control.label || control.labels.join(' ')) ||
      control.placeholder ||
      (isChoice ? humanizeQuestionName(control.groupName || control.name || control.id) : '')
    );
    if (!prompt) continue;

    const kind: BrowserApplicationQuestionKind = isRadio || (isSelect && !control.multiple)
      ? 'single-choice'
      : isCheckbox
        ? 'checkbox'
        : isSelect
          ? 'multi-select'
          : tagName === 'textarea'
            ? 'long-text'
            : type === 'date'
              ? 'date'
              : type === 'number'
                ? 'number'
                : 'short-text';
    const groupingKey = isRadio && control.groupName
      ? `radio:${control.groupName}`
      : isCheckbox && control.groupName && control.groupLabel
        ? `checkbox:${control.groupName}`
        : `field:${control.id || control.name || index}`;
    const existing = grouped.get(groupingKey);
    const options = isChoice
      ? [cleanQuestionText(control.optionLabel || control.labels.join(' '))]
      : (control.choices ?? []).map(cleanQuestionText);
    const validOptions = options.filter(Boolean).slice(0, 30);

    if (existing) {
      existing.required ||= control.required;
      for (const option of validOptions) {
        if (!existing.options.includes(option) && existing.options.length < 30) existing.options.push(option);
      }
    } else {
      grouped.set(groupingKey, {
        prompt,
        kind,
        required: control.required,
        options: [...new Set(validOptions)]
      });
    }
    if (grouped.size >= 40) break;
  }

  return [...grouped.values()].map((question, index) => ({
    id: `question-${index + 1}`,
    prompt: question.prompt,
    kind: question.kind,
    required: question.required,
    options: question.options
  }));
}

export async function getApplicationBrowserQuestions(applicationId: string): Promise<BrowserApplicationQuestion[]> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before reviewing its questions.', 409);
  }
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Question review was stopped.', 409);
  }

  const controls = await session.page.locator('input, textarea, select').evaluateAll((elements) =>
    elements.flatMap((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      if (control.disabled || ((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.readOnly) || control.getClientRects().length === 0) return [];
      if (tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type)) return [];

      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const ariaLabelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const name = control.getAttribute('name') ?? '';
      const id = control.id;
      const isChoice = type === 'radio' || type === 'checkbox';
      const choices = control instanceof HTMLSelectElement
        ? Array.from(control.options).filter((option) => !option.disabled)
          .map((option) => option.label || option.textContent || '')
        : [];

      return [{
        tagName,
        type,
        name,
        id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        label: labels.join(' '),
        labels,
        ariaLabel: control.getAttribute('aria-label') ?? ariaLabelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        groupLabel: groupLabel ?? '',
        groupName: name || id,
        optionLabel: isChoice ? labels.join(' ') : '',
        choices,
        multiple: control instanceof HTMLSelectElement && control.multiple,
        required: control.required
      }];
    })
  );

  return buildBrowserApplicationQuestions(controls);
}


export type BrowserReviewFieldStatus = 'populated' | 'empty' | 'manual-review';

export interface BrowserReviewField {
  label: string;
  type: string;
  required: boolean;
  status: BrowserReviewFieldStatus;
}

export interface BrowserReviewAttachmentField {
  label: string;
  required: boolean;
  files: Array<{ name: string; sizeBytes: number; contentType: string }>;
}

export interface BrowserFinalApplicationReview {
  employerName: string;
  role: string;
  pageUrl: string;
  reviewedAt: string;
  fields: BrowserReviewField[];
  additionalFieldCount: number;
  attachments: BrowserReviewAttachmentField[];
}

export interface BrowserReviewControl extends BrowserFormField {
  required: boolean;
  visible?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}

function browserReviewFieldLabel(control: BrowserReviewControl): string {
  return cleanQuestionText(
    control.label ||
    control.ariaLabel ||
    control.placeholder ||
    humanizeQuestionName(control.name || control.id) ||
    'Unlabeled field'
  ) || 'Unlabeled field';
}

export function buildBrowserReviewFields(
  controls: readonly BrowserReviewControl[],
  populatedStandardFields: ReadonlySet<number>
): BrowserReviewField[] {
  const fields = new Map<string, BrowserReviewField>();
  for (const [index, control] of controls.entries()) {
    const tagName = control.tagName.toLowerCase();
    const type = control.type.toLowerCase();
    if (control.visible === false || control.disabled || control.readOnly) continue;
    if (!['input', 'textarea', 'select'].includes(tagName)) continue;
    if (tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type)) continue;

    const standardField = classifyConfirmedProfileField(control);
    const label = browserReviewFieldLabel(control);
    const field: BrowserReviewField = {
      label,
      type: tagName === 'input' ? type : tagName,
      required: control.required,
      status: standardField
        ? populatedStandardFields.has(index) ? 'populated' : 'empty'
        : 'manual-review'
    };
    const groupKey = (type === 'radio' || type === 'checkbox') && control.name
      ? `${type}:${control.name}:${label}`
      : `${tagName}:${control.name || control.id || index}`;
    if (!fields.has(groupKey)) fields.set(groupKey, field);
    if (fields.size >= 60) break;
  }
  return [...fields.values()];
}

export async function getBrowserFinalApplicationReview(applicationId: string): Promise<BrowserFinalApplicationReview> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before reviewing it.', 409);
  }
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Final review was stopped.', 409);
  }

  const controls = await session.page.locator('input, textarea, select').evaluateAll((elements) =>
    elements.map((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const ariaLabelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      return {
        tagName,
        type,
        name: control.getAttribute('name') ?? '',
        id: control.id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        label: groupLabel || labels.join(' '),
        ariaLabel: control.getAttribute('aria-label') ?? ariaLabelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        required: control.required,
        visible: control.getClientRects().length > 0,
        disabled: control.disabled,
        readOnly: (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.readOnly
      };
    })
  );

  const populatedStandardFields = new Set<number>();
  for (const [index, control] of controls.entries()) {
    if (!control.visible || control.disabled || control.readOnly) continue;
    if (!classifyConfirmedProfileField(control)) continue;
    try {
      const value = await session.page.locator('input, textarea, select').nth(index).inputValue({ timeout: 1500 });
      if (value.trim()) populatedStandardFields.add(index);
    } catch {
      continue;
    }
  }

  const attachments = await session.page.locator('input[type="file"]').evaluateAll((elements) =>
    elements.slice(0, 20).map((element) => {
      const control = element as HTMLInputElement;
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const labelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const fieldLabel = labels.join(' ') || control.getAttribute('aria-label') || labelledBy ||
        control.getAttribute('name') || control.id || 'File attachment';
      return {
        label: fieldLabel.replace(/\\s+/g, ' ').trim().slice(0, 200),
        required: control.required,
        files: Array.from(control.files ?? []).slice(0, 10).map((file) => ({
          name: file.name.slice(0, 200),
          sizeBytes: file.size,
          contentType: file.type.slice(0, 120)
        }))
      };
    })
  );

  const url = new URL(await session.page.url());
  return {
    employerName: session.details.employerName,
    role: session.details.title,
    pageUrl: `${url.origin}${url.pathname}`,
    reviewedAt: new Date().toISOString(),
    fields: buildBrowserReviewFields(controls, populatedStandardFields),
    additionalFieldCount: Math.max(0, controls.filter((control) =>
      control.visible && !control.disabled && !control.readOnly &&
      ['input', 'textarea', 'select'].includes(control.tagName) &&
      !(control.tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(control.type))
    ).length - 60),
    attachments
  };
}

export interface BrowserAutofillResult {
  filledCount: number;
  fields: ConfirmedProfileField[];
}

export async function autofillConfirmedProfile(applicationId: string): Promise<BrowserAutofillResult> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before autofilling.', 409);
  }
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Autofill was stopped.', 409);
  }

  const profile = getConfirmedResumeProfile();
  if (!profile) {
    throw new BrowserAssistanceError('Confirm your resume profile before using autofill.', 409);
  }

  const controls = await session.page.locator('input, textarea').evaluateAll((elements) =>
    elements.map((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement;
      return {
        tagName: control.tagName.toLowerCase(),
        type: control instanceof HTMLInputElement ? control.type.toLowerCase() : 'textarea',
        name: control.getAttribute('name') ?? '',
        id: control.id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        label: Array.from(control.labels ?? []).map((label) => label.textContent ?? '').join(' '),
        ariaLabel: control.getAttribute('aria-label') ?? '',
        placeholder: control.getAttribute('placeholder') ?? '',
        value: control.value,
        disabled: control.disabled,
        readOnly: control.readOnly
      };
    })
  );

  const fields = new Set<ConfirmedProfileField>();
  let filledCount = 0;
  for (const [index, control] of controls.entries()) {
    if (control.disabled || control.readOnly || control.value.trim()) continue;
    const field = classifyConfirmedProfileField(control);
    if (!field) continue;
    const value = confirmedProfileFieldValue(field, profile);
    if (!value) continue;

    const locator = session.page.locator('input, textarea').nth(index);
    try {
      if (!(await locator.isVisible()) || !(await locator.isEnabled())) continue;
      if ((await locator.inputValue()).trim()) continue;
      await locator.fill(value, { timeout: 2500 });
      filledCount += 1;
      fields.add(field);
    } catch {
      continue;
    }
  }

  return { filledCount, fields: [...fields] };
}

export async function handoffExternalCredentialToActiveBrowser(
  expectedHost: string,
  credential: { username: string | null; password: string }
): Promise<{ usernameFilled: boolean; passwordFilled: boolean; host: string }> {
  const session = activeSession;
  if (!session || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the visible assisted browser for this application before handing off credentials.', 409);
  }
  const applicationId = session.details.applicationId;
  const target = getBrowserTarget(applicationId);
  let currentUrl: URL;
  try { currentUrl = new URL(await session.page.url()); } catch { throw new BrowserAssistanceError('The active browser page is not a valid destination.', 409); }
  if (!target || target.host !== expectedHost || session.details.host !== expectedHost ||
      currentUrl.protocol !== 'https:' || currentUrl.hostname.toLowerCase() !== expectedHost ||
      !isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider)) {
    throw new BrowserAssistanceError('Credential handoff was blocked because the active page does not exactly match the linked password-manager URL.', 403);
  }
  if (!credential.password || credential.password.length > 2048) {
    throw new BrowserAssistanceError('The selected password-manager item has no valid password.', 422);
  }

  const passwordFields = session.page.locator('input[type="password"]:visible');
  if (await passwordFields.count() !== 1) {
    throw new BrowserAssistanceError('Credential handoff requires exactly one visible password field. Nothing was filled.', 422);
  }
  const passwordField = passwordFields.first();
  if (!(await passwordField.isEnabled()) || await passwordField.isDisabled() || (await passwordField.inputValue()).trim()) {
    throw new BrowserAssistanceError('The password field is disabled or already contains a value. Nothing was overwritten.', 409);
  }
  const passwordSignal = await passwordField.evaluate((element) => {
    const input = element as HTMLInputElement;
    return [
      input.autocomplete,
      input.name,
      input.id,
      input.getAttribute('aria-label') ?? '',
      Array.from(input.labels ?? []).map((label) => label.textContent ?? '').join(' ')
    ].join(' ').toLowerCase();
  });
  if (!passwordSignal.includes('current-password') && !/(current password|login password|sign in password|sign-in password)/.test(passwordSignal)) {
    throw new BrowserAssistanceError('The password field is not identified as an existing sign-in field. Nothing was filled.', 422);
  }

  let usernameFieldIndex: number | null = null;
  if (credential.username) {
    const usernameCandidates = await session.page.locator('input:visible').evaluateAll((elements) =>
      elements.flatMap((element, index) => {
        const input = element as HTMLInputElement;
        const signal = [
          input.getAttribute('autocomplete') ?? '',
          input.getAttribute('name') ?? '',
          input.id,
          input.getAttribute('aria-label') ?? '',
          input.getAttribute('placeholder') ?? '',
          Array.from(input.labels ?? []).map((label) => label.textContent ?? '').join(' ')
        ].join(' ').toLowerCase();
        if (input.disabled || input.readOnly || input.type === 'password' || !['text', 'email'].includes(input.type)) return [];
        if (input.getClientRects().length === 0 || !(/username|user name|login/.test(signal) || input.autocomplete.toLowerCase() === 'username')) return [];
        return [{ index, value: input.value }];
      })
    );
    if (usernameCandidates.length > 1) {
      throw new BrowserAssistanceError('More than one possible username field was found. Nothing was filled.', 422);
    }
    if (usernameCandidates.length === 1 && !usernameCandidates[0]!.value.trim()) usernameFieldIndex = usernameCandidates[0]!.index;
  }

  if (usernameFieldIndex !== null) {
    await session.page.locator('input:visible').nth(usernameFieldIndex).fill(credential.username!, { timeout: 2500 });
  }
  await passwordField.fill(credential.password, { timeout: 2500 });
  return { usernameFilled: usernameFieldIndex !== null, passwordFilled: true, host: expectedHost };
}



export async function stopBrowserProfileSession(accountId: string): Promise<boolean> {
  const current = activeSession;
  if (!current || current.details.accountId !== accountId) return false;
  return stopApplicationBrowserAssistance(current.details.applicationId);
}

export async function attachResumeToActiveBrowser(
  applicationId: string,
  resumeId: string,
  attachmentIndex: number
): Promise<{ filename: string; fieldIndex: number }> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the visible assisted browser before attaching a resume.', 409);
  }
  if (!Number.isInteger(attachmentIndex) || attachmentIndex < 0 || attachmentIndex > 20) {
    throw new BrowserAssistanceError('Choose a valid attachment field.', 400);
  }
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Attachment stopped.', 409);
  }
  requireApplicationCapability(applicationId, 'attach');
  const download = getResumeDocument(resumeId);
  if (!download) throw new BrowserAssistanceError('The selected resume was not found.', 404);
  try {
    await session.page.setInputFiles('input[type="file"]', [{
      name: download.document.filename,
      contentType: download.document.contentType,
      bytes: download.bytes
    }], attachmentIndex);
    getDatabase().sqlite.prepare(
      "INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, 'application_resume_attached', 'application', ?, ?)"
    ).run(randomUUID(), applicationId, new Date().toISOString());
    return { filename: download.document.filename, fieldIndex: attachmentIndex };
  } finally {
    download.bytes.fill(0);
  }
}

export async function submitApplicationThroughActiveBrowser(
  applicationId: string,
  expectedHost: string
): Promise<{ clicked: boolean; confirmationDetected: boolean; host: string }> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before submitting.', 409);
  }
  requireApplicationCapability(applicationId, 'submit');
  const target = getBrowserTarget(applicationId);
  let currentUrl: URL;
  try { currentUrl = new URL(await session.page.url()); }
  catch { throw new BrowserAssistanceError('The active browser destination is invalid.', 409); }
  if (!target || target.host !== expectedHost || session.details.host !== expectedHost ||
      currentUrl.protocol !== 'https:' || currentUrl.hostname.toLowerCase() !== expectedHost ||
      !isPermittedBrowserRequestUrl(currentUrl.toString(), session.details.provider)) {
    throw new BrowserAssistanceError('Submission was blocked because the active employer host does not match the reviewed permission record.', 403);
  }
  const application = getDatabase().sqlite.prepare('SELECT final_reviewed_at FROM applications WHERE id = ?')
    .get(applicationId) as { final_reviewed_at: string | null } | undefined;
  if (!application?.final_reviewed_at) {
    throw new BrowserAssistanceError('Complete and confirm the application preparation checklist and final review first.', 409);
  }
  const review = await getBrowserFinalApplicationReview(applicationId);
  if (review.fields.some((field) => field.required && field.status === 'empty') ||
      review.attachments.some((attachment) => attachment.required && attachment.files.length === 0)) {
    throw new BrowserAssistanceError('Required application fields or attachments are missing. Review the employer form before submission.', 409);
  }
  const pageText = await session.page.locator('body').evaluate((element) => (element.textContent ?? '').slice(0, 50000));
  const challenge = /captcha|verify you are human|unusual traffic|access denied|too many requests|rate limit|automated requests|robot check|security challenge/i;
  if (challenge.test(pageText) || challenge.test(currentUrl.toString())) {
    throw new BrowserAssistanceError('The employer displayed a security or access challenge. Automation has stopped; complete any permitted verification yourself.', 423);
  }
  await session.page.clickSubmit();
  await new Promise((resolve) => setTimeout(resolve, 2500));
  const finalUrl = await session.page.url();
  const finalText = await session.page.locator('body').evaluate((element) => (element.textContent ?? '').slice(0, 50000));
  const parsedFinalUrl = new URL(finalUrl);
  const confirmationDetected =
    /thank you|application (?:has been|was|is) (?:successfully )?submitted|we received your application|your application has been received|submission complete/i.test(finalText) ||
    /\/(?:confirmation|thank-you|success)(?:\/|$|[?#])/i.test(parsedFinalUrl.pathname + parsedFinalUrl.search);
  return { clicked: true, confirmationDetected, host: expectedHost };
}

export async function stopApplicationBrowserAssistance(applicationId: string): Promise<boolean> {
  if (!activeSession || activeSession.details.applicationId !== applicationId) return false;
  const current = activeSession;
  activeSession = null;
  await current.driverSession.close();
  return true;
}

export function getApplicationBrowserAssistanceSession(applicationId: string): BrowserAssistanceSession | null {
  return activeSession?.details.applicationId === applicationId ? activeSession.details : null;
}
