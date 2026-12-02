import { isApplicationAdapterHost, resolveApplicationAdapterUrl, resolveApplicationAdapterUrlFromCandidates } from '../application-adapters.js';
import type { BrowserDriverAttention, BrowserPage, BrowserPageInspection, BrowserProvider } from './browser-driver.js';
import { resolveApplicationFormFieldSelector } from './browser-assistance-questions.js';

export type BrowserVerificationKind = BrowserDriverAttention['kind'] | 'captcha' | 'mfa' | 'access_denied' | 'rate_limit' | 'session_interrupted';

export interface BrowserVerificationAttention {
  kind: BrowserVerificationKind;
  message: string;
  detectedAt: string;
}


const AUXILIARY_HOSTS = new Set([
  'www.google.com',
  'www.gstatic.com',
  'www.recaptcha.net',
  'recaptcha.net',
  'www.hcaptcha.com',
  'hcaptcha.com'
]);
const GREENHOUSE_GEOCODING_HOST = 'api-geocode-earth-proxy.greenhouse.io';

export function detectBrowserVerification(inspection: BrowserPageInspection): BrowserVerificationAttention | null {
  const signals = inspection.verificationSignals;
  const detectedAt = new Date().toISOString();
  if (inspection.httpStatus === 429) {
    return { kind: 'rate_limit', message: 'The employer is rate-limiting this session. Follow the employer’s instructions and wait before continuing. Maxer has paused browser assistance and will not retry or bypass the restriction.', detectedAt };
  }
  if (signals?.captchaChallengeVisible) {
    return { kind: 'captcha', message: 'Complete the CAPTCHA or human verification in the visible employer browser. Do not bypass it. Then select “Resume after verification”; Maxer will check that the challenge is gone first.', detectedAt };
  }
  if (signals?.otpInputVisible) {
    return { kind: 'mfa', message: 'Complete the employer’s MFA or identity verification in the visible browser. Then select “Resume after verification”; Maxer will check that the challenge is gone first.', detectedAt };
  }
  if ([401, 403].includes(inspection.httpStatus ?? 0)) {
    return { kind: 'access_denied', message: 'The employer has denied access to this page. Follow the employer’s instructions or contact the employer. Maxer has paused browser assistance and will not retry or bypass the restriction.', detectedAt };
  }
  return null;
}

export type BrowserPageKind =
  | 'job_posting'
  | 'application_form'
  | 'login'
  | 'account_creation'
  | 'verification'
  | 'confirmation'
  | 'closed_posting'
  | 'session_expired'
  | 'already_applied'
  | 'email_verification'
  | 'error'
  | 'unknown';

export interface BrowserPageControlSignal {
  type: string;
  formSignal: string;
  label: string;
}

function hasBrowserApplicationForm(controls: readonly BrowserPageControlSignal[]): boolean {
  return controls.some((control) => control.type === 'file') ||
    controls.some((control) => /\b(application|candidate|job application)\b/i.test(control.formSignal)) ||
    controls.filter((control) =>
      /\b(first name|last name|given name|family name|email|phone|resume|cover letter|work authorization|years of experience)\b/i.test(control.label)
    ).length >= 2;
}

export async function getBrowserPageControlSignals(page: BrowserPage, provider: BrowserProvider): Promise<BrowserPageControlSignal[]> {
  const selector = await resolveApplicationFormFieldSelector(page, provider);
  return page.locator(selector).evaluateAll((elements) =>
    elements.flatMap((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : control.tagName.toLowerCase();
      const style = getComputedStyle(control);
      if (control.disabled || control.getClientRects().length === 0 || style.visibility === 'hidden' ||
          style.display === 'none' || control.getAttribute('aria-hidden') === 'true' ||
          control.closest('[aria-hidden="true"]') ||
          (control instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'reset', 'image'].includes(type))) return [];
      const form = control.closest('form');
      const applicationContainer = control.closest(
        '[data-automation-id*="application"], [data-testid*="application"], [data-test*="application"], [class*="application"], main, [role="main"]'
      );
      const formSignal = [
        form?.id, form?.getAttribute('name'), form?.className, form?.getAttribute('action'),
        applicationContainer?.id, applicationContainer?.getAttribute('data-automation-id'),
        applicationContainer?.getAttribute('data-testid'), applicationContainer?.getAttribute('class')
      ].filter(Boolean).join(' ');
      // oxlint-disable-next-line eslint/no-underscore-dangle -- stable name of the injected browser-page bridge.
      const metadata = window.__maxerBrowserPageHelpers?.extractFieldMetadata(control);
      const label = metadata?.label || [
        ...Array.from(control.labels ?? []).map((item) => item.textContent ?? ''),
        control.getAttribute('aria-label') ?? '',
        control.getAttribute('placeholder') ?? '',
        control.getAttribute('name') ?? '',
        control.id
      ].join(' ').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
      return [{ type, formSignal, label }];
    })
  );
}

export function classifyBrowserPageKind(
  inspection: BrowserPageInspection,
  controls: readonly BrowserPageControlSignal[]
): BrowserPageKind {
  const pageUrl = inspection.url.toLowerCase();
  const content = (inspection.title + ' ' + inspection.text).slice(0, 10_000);
  if (/verify (?:your )?email|email verification|confirm (?:your )?email address|check your email to (?:verify|continue)|enter the (?:verification )?code (?:we )?sent to your email|check your inbox to verify/i.test(content)) return 'email_verification';
  if (/you (?:have already|already) applied|application already submitted|already submitted an application|you previously applied|application on file|already applied for this (?:job|role|position)/i.test(content)) return 'already_applied';
  if (/session (?:has )?expired|your session has expired|please sign in again|sign in to continue|log in to continue|authentication required/i.test(content) || /(?:session-expired|session_timeout|reauthenticate)/i.test(pageUrl)) return 'session_expired';
  if (detectBrowserVerification(inspection)) return 'verification';
  const hasFileInput = controls.some((control) => control.type === 'file');
  const passwordFields = controls.filter((control) => control.type === 'password').length;
  const hasProfileControls = controls.filter((control) =>
    /\b(first name|last name|given name|family name|email|phone|resume|cover letter|work authorization|years of experience)\b/i.test(control.label)
  ).length;
  if (!hasFileInput && passwordFields >= 2) return 'account_creation';
  if (!hasFileInput && passwordFields === 1 && hasProfileControls < 2) return 'login';
  const hasApplicationForm = hasBrowserApplicationForm(controls);
  if ([404, 410].includes(inspection.httpStatus ?? 0) ||
      (!hasApplicationForm && /no longer accepting applications|position has been filled|job posting (?:is )?closed|applications are no longer being accepted|position (?:is )?no longer available|job (?:is )?no longer available|this role has been filled|applications for (?:this|the) (?:position|role) have closed|vacancy is no longer open|no longer taking applications/i.test(content))) {
    return 'closed_posting';
  }
  if ((inspection.httpStatus ?? 0) >= 500) return 'error';
  if (!hasApplicationForm &&
      (/(?:confirmation|thank-you|application-received|submission-success)/i.test(pageUrl) ||
       /thank you for applying|application (?:has been )?submitted|successfully submitted|we received your application|application received|your application was received/i.test(content))) {
    return 'confirmation';
  }
  if (hasApplicationForm) return 'application_form';
  return controls.length ? 'job_posting' : 'unknown';
}

export function resolveSupportedApplicationUrl(
  value: string | null | undefined,
  sourceKind: string | null = null
): { provider: BrowserProvider; url: string; host: string } | null {
  const resolved = resolveApplicationAdapterUrl(value);
  if (!resolved || (sourceKind !== null && sourceKind !== resolved.adapter.id)) return null;
  return { provider: resolved.adapter.id, url: resolved.url, host: resolved.host };
}

export function resolveSupportedApplicationUrlFromCandidates(
  values: readonly (string | null | undefined)[],
  customCandidates: readonly (string | null | undefined)[] = values
): { provider: BrowserProvider; url: string; host: string } | null {
  const resolved = resolveApplicationAdapterUrlFromCandidates(values, false) ??
    resolveApplicationAdapterUrlFromCandidates(customCandidates);
  return resolved
    ? { provider: resolved.adapter.id, url: resolved.url, host: resolved.host }
    : null;
}

export function isPermittedBrowserRequestUrl(value: string, provider: BrowserProvider, expectedHost?: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const hostname = url.hostname.toLowerCase();
  if (AUXILIARY_HOSTS.has(hostname) || (provider === 'greenhouse' && hostname === GREENHOUSE_GEOCODING_HOST)) return true;
  if (provider === 'custom') return Boolean(expectedHost && hostname === expectedHost.toLowerCase() && isApplicationAdapterHost(hostname, 'custom'));
  if (expectedHost && hostname !== expectedHost.toLowerCase()) return false;
  return isApplicationAdapterHost(hostname, provider);
}
