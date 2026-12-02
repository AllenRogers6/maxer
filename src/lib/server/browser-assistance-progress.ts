// oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash } from 'node:crypto';
import {
  resolveConfiguredEmployerApplicationLandingUrl,
  type ApplicationAdapterMappingConfig
} from '../application-adapter-config.js';
import { isApplicationAdapterHost, resolveEmployerApplicationLandingUrl } from '../application-adapters.js';
import type { BrowserPage, BrowserProvider, BrowserDriverSession } from './browser-driver.js';
import { BrowserAssistanceError } from './browser-assistance-errors.js';
import { cleanBrowserLabel } from './browser-assistance-profile.js';
import { resolveApplicationFormFieldSelector } from './browser-assistance-questions.js';
import { getBrowserPageControlSignals, classifyBrowserPageKind, resolveSupportedApplicationUrl, isPermittedBrowserRequestUrl } from './browser-assistance-page.js';
import { getSearchPreferences } from './jobs.js';
import { recordBrowserDebug } from './browser-debug.js';
import { getConnectedAccount } from './connected-accounts.js';

export interface BrowserProgressSessionDetails {
  id: string;
  applicationId: string;
  accountId: string | null;
  provider: BrowserProvider;
  employerName: string;
  title: string;
  host: string;
  startedAt: string;
  status: 'running' | 'paused' | 'interrupted' | 'stopped';
  attention: import('./browser-assistance-page.js').BrowserVerificationAttention | null;
  recovered?: boolean;
  headless: boolean;
}

export interface BrowserProgressSession {
  details: BrowserProgressSessionDetails;
  page: BrowserPage;
  driverSession: Pick<BrowserDriverSession, 'isConnected'>;
}

export interface BrowserProgressRuntime {
  getSession(applicationId: string): BrowserProgressSession | null;
  requireRunningBrowserSession(session: BrowserProgressSession): Promise<void>;
  persistBrowserSession(details: BrowserProgressSessionDetails): boolean;
  setApplicationBrowserAssistanceUrl(applicationId: string, value: string): string;
  getMappingConfig(applicationId: string): ApplicationAdapterMappingConfig;
}

export async function advanceToApplicationFormForSession(applicationId: string, runtime: BrowserProgressRuntime): Promise<boolean> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before advancing to the application form.', 409);
  }
  await runtime.requireRunningBrowserSession(session);
  const mappingConfig = runtime.getMappingConfig(applicationId);
  const currentUrl = new URL(await session.page.url());
  const configuredLandingUrl = resolveConfiguredEmployerApplicationLandingUrl({
    sourceUrl: currentUrl.toString(),
    sourceHost: currentUrl.hostname,
    targetHost: session.details.host,
    config: mappingConfig,
    isAllowedTargetHost: (host) => isApplicationAdapterHost(host, session.details.provider)
  });
  const employerApplicationLandingUrl = configuredLandingUrl ?? resolveEmployerApplicationLandingUrl(currentUrl.toString());
  if (employerApplicationLandingUrl) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'routing employer listing to application landing page', { host: currentUrl.hostname });
    await session.page.navigate(employerApplicationLandingUrl);
    runtime.setApplicationBrowserAssistanceUrl(applicationId, employerApplicationLandingUrl);
    return true;
  }
  if (!isPermittedBrowserRequestUrl(currentUrl.toString(), session.details.provider, session.details.host)) {
    const destination = resolveSupportedApplicationUrl(currentUrl.toString());
    if (!destination || destination.provider === 'custom') {
      throw new BrowserAssistanceError('The employer page is no longer on the permitted host.', 403);
    }
    runtime.setApplicationBrowserAssistanceUrl(applicationId, destination.url);
    session.details.provider = destination.provider;
    session.details.host = destination.host;
    if (session.details.accountId && getConnectedAccount(session.details.accountId)?.platformId !== destination.provider) {
      session.details.accountId = null;
    }
    runtime.persistBrowserSession(session.details);
  }
  const applicationControls = await getBrowserPageControlSignals(session.page, session.details.provider);
  const pageInspection = await session.page.inspect();
  const pageKind = classifyBrowserPageKind(pageInspection, applicationControls);
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'employer page classified', {
    provider: session.details.provider,
    host: currentUrl.hostname,
    pageKind,
    controls: applicationControls.length,
    hasMainDocumentStatus: pageInspection.httpStatus !== null
  });
  if (pageKind === 'application_form') {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form detected', { provider: session.details.provider, host: currentUrl.hostname, controls: applicationControls.length });
    return false;
  }
  if (pageKind === 'verification') {
    throw new BrowserAssistanceError('The employer requires verification or has denied access. Complete the employer’s verification manually before continuing.', 423);
  }
  if (pageKind === 'email_verification') throw new BrowserAssistanceError('The employer requires email verification. Complete it in the visible browser, then continue Auto Apply.', 423);
  if (pageKind === 'session_expired') throw new BrowserAssistanceError('The employer session expired. Sign in again in the visible browser, then continue Auto Apply.', 423);
  if (pageKind === 'already_applied') throw new BrowserAssistanceError('The employer indicates that an application already exists. Maxer will not submit again; verify the application status directly.', 409);
  if (pageKind === 'login' || pageKind === 'account_creation') {
    throw new BrowserAssistanceError('The employer requires sign-in or account creation. Complete that step in the visible browser, then continue Auto Apply.', 423);
  }
  if (pageKind === 'closed_posting') {
    throw new BrowserAssistanceError('This employer posting appears to be closed or no longer accepting applications.', 410);
  }
  if (pageKind === 'confirmation') {
    throw new BrowserAssistanceError('The employer page shows an application confirmation. Maxer will not submit the application again.', 409);
  }
  if (pageKind === 'error') {
    throw new BrowserAssistanceError('The employer application page returned a server error. Maxer stopped without retrying.', 502);
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'employer posting inspected', { provider: session.details.provider, host: currentUrl.hostname, controls: applicationControls.length });
  const selector = ['a, button, [role="button"]', ...mappingConfig.landingPage.applyLinkSelectors].join(', ');
  const rawCandidates = await session.page.locator(selector).evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLElement;
      if (control.closest('form') || control.getAttribute('aria-disabled') === 'true' ||
          (control instanceof HTMLButtonElement && control.disabled) ||
          control.getClientRects().length === 0 || getComputedStyle(control).visibility === 'hidden') return [];
      const label = (control.innerText || control.getAttribute('aria-label') || '')
        .replace(/\s+/g, ' ').trim();
      let href = '';
      if (control instanceof HTMLAnchorElement) {
        try {
          const target = new URL(control.href);
          if (target.protocol !== 'https:' || target.username || target.password || target.port) return [];
          href = target.toString();
        } catch { return []; }
      }
      return [{ index, label, href }];
    })
  );
  const allowedApplyLabels = new Set([
    'apply', 'apply now', 'apply for this job', 'apply to this job', 'start application', 'begin application', 'continue application',
    ...mappingConfig.landingPage.applyLinkLabels
  ].map((label) => label.replace(/\s+/g, ' ').trim().toLowerCase()));
  const candidates = rawCandidates.filter((candidate) => allowedApplyLabels.has(candidate.label.toLowerCase()));
  const rawApplicationLinks = await session.page.locator('a[href]').evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const anchor = element as HTMLAnchorElement;
      if (anchor.closest('form') || anchor.getAttribute('aria-disabled') === 'true' ||
          anchor.getClientRects().length === 0 || getComputedStyle(anchor).visibility === 'hidden') return [];
      const label = (anchor.innerText || anchor.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      const embeddedApplication = /\/embed\/job_app(?:[/?#]|$)/i.test(anchor.pathname);
      return [{ index, label, href: anchor.href, embeddedApplication }];
    })
  );
  const applicationLinks = rawApplicationLinks.filter((link) => link.embeddedApplication || allowedApplyLabels.has(link.label.toLowerCase()));
  const resolvedApplicationLinks = applicationLinks.flatMap((link) => {
    const destination = resolveSupportedApplicationUrl(link.href);
    return destination && destination.provider !== 'custom'
      ? [{ ...link, selector: 'a[href]' }]
      : [];
  });
  const safeApplyCandidates = candidates.filter((candidate) => {
    if (!candidate.href) return true;
    try {
      const destination = new URL(candidate.href);
      if (destination.hostname.toLowerCase() === currentUrl.hostname.toLowerCase()) return true;
      const resolved = resolveSupportedApplicationUrl(candidate.href);
      return Boolean(resolved && resolved.provider !== 'custom');
    } catch {
      return false;
    }
  }).map((candidate) => ({ ...candidate, selector }));
  const safeCandidates = resolvedApplicationLinks.length ? resolvedApplicationLinks : safeApplyCandidates;
  if (!safeCandidates.length) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'no supported Apply control found', { provider: session.details.provider, host: currentUrl.hostname }, 'warn');
    throw new BrowserAssistanceError('Maxer could not locate a supported Apply control on this employer page. Open the employer’s Apply control in the visible browser, wait for the application form to load, then select Continue Auto Apply.', 409);
  }
  const longestLabel = Math.max(...safeCandidates.map((item) => item.label.length));
  const best = safeCandidates.filter((item) => item.label.length === longestLabel);
  const [selected] = best;
  if (best.length !== 1 || !selected) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Apply control selection ambiguous', { candidates: safeCandidates.length }, 'warn');
    throw new BrowserAssistanceError('Multiple equally likely Apply controls were found. Select the correct Apply control manually in the visible browser, then continue Auto Apply.', 409);
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'opening supported application destination', {
    provider: session.details.provider,
    host: currentUrl.hostname,
    candidates: safeCandidates.length
  });
  const selectedDestination = selected.href ? resolveSupportedApplicationUrl(selected.href) : null;
  if (selectedDestination && selectedDestination.provider !== 'custom') {
    await session.page.navigate(selectedDestination.url);
  } else if (selected.href) {
    if (!isPermittedBrowserRequestUrl(selected.href, session.details.provider, session.details.host)) {
      throw new BrowserAssistanceError('The employer Apply link points outside the permitted application host.', 403);
    }
    await session.page.navigate(selected.href);
  } else {
    await session.page.locator(selected.selector).nth(selected.index).click({ timeout: 2000 });
  }

  const transitionDeadline = Date.now() + 10_000;
  let nextUrl = new URL(await session.page.url());
  let nextInspection = await session.page.inspect();
  let nextControls = await getBrowserPageControlSignals(session.page, session.details.provider);
  let nextKind = classifyBrowserPageKind(nextInspection, nextControls);
  while (Date.now() < transitionDeadline &&
    nextUrl.toString() === currentUrl.toString() &&
    ['job_posting', 'unknown'].includes(nextKind)) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await runtime.requireRunningBrowserSession(session);
    nextUrl = new URL(await session.page.url());
    nextInspection = await session.page.inspect();
    nextControls = await getBrowserPageControlSignals(session.page, session.details.provider);
    nextKind = classifyBrowserPageKind(nextInspection, nextControls);
  }

  if (nextUrl.hostname.toLowerCase() !== currentUrl.hostname.toLowerCase()) {
    const destination = resolveSupportedApplicationUrl(nextUrl.toString());
    if (!destination || destination.provider === 'custom') {
      throw new BrowserAssistanceError('The employer Apply link left the page for an unsupported destination. Continue manually in the visible browser.', 403);
    }
    runtime.setApplicationBrowserAssistanceUrl(applicationId, destination.url);
    session.details.provider = destination.provider;
    session.details.host = destination.host;
    if (session.details.accountId && getConnectedAccount(session.details.accountId)?.platformId !== destination.provider) {
      session.details.accountId = null;
    }
    runtime.persistBrowserSession(session.details);
  } else if (nextUrl.toString() !== currentUrl.toString()) {
    runtime.setApplicationBrowserAssistanceUrl(applicationId, nextUrl.toString());
  }

  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer Apply link moved outside the permitted application host.', 403);
  }
  if (nextKind === 'application_form') {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form appeared after Apply navigation', {
      provider: session.details.provider,
      controls: nextControls.length
    });
    return false;
  }
  if (nextKind === 'verification') {
    throw new BrowserAssistanceError('The employer requires verification or has denied access. Complete the employer’s verification manually before continuing.', 423);
  }
  if (nextKind === 'email_verification') {
    throw new BrowserAssistanceError('The employer requires email verification. Complete it in the visible browser, then continue Auto Apply.', 423);
  }
  if (nextKind === 'session_expired') {
    throw new BrowserAssistanceError('The employer session expired during Apply navigation. Sign in again in the visible browser, then continue Auto Apply.', 423);
  }
  if (nextKind === 'already_applied') {
    throw new BrowserAssistanceError('The employer indicates that an application already exists. Maxer will not submit again; verify the application status directly.', 409);
  }
  if (nextKind === 'login' || nextKind === 'account_creation') {
    throw new BrowserAssistanceError('The employer requires sign-in or account creation. Complete that step in the visible browser, then continue Auto Apply.', 423);
  }
  if (nextKind === 'closed_posting') {
    throw new BrowserAssistanceError('This employer posting appears to be closed or no longer accepting applications.', 410);
  }
  if (nextKind === 'confirmation') {
    throw new BrowserAssistanceError('The employer page shows an application confirmation. Maxer will not submit the application again.', 409);
  }
  if (nextKind === 'error') {
    throw new BrowserAssistanceError('The employer application page returned a server error. Maxer stopped without retrying.', 502);
  }
  if (nextUrl.toString() === currentUrl.toString()) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Apply control did not produce a detectable page transition', {
      provider: session.details.provider,
      pageKind: nextKind,
      controls: nextControls.length
    }, 'warn');
    throw new BrowserAssistanceError('Maxer clicked Apply but could not confirm that the employer opened an application form. Continue in the visible browser.', 409);
  }
  await runtime.requireRunningBrowserSession(session);
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'employer Apply navigation completed', {
    provider: session.details.provider,
    host: nextUrl.hostname,
    pageKind: nextKind,
    controls: nextControls.length
  });
  return true;
}

export interface BrowserFormProgressState {
  url: string;
  stepFingerprint: string;
  controlFingerprint: string;
  invalidControlIds: string[];
  alertFingerprints: string[];
}

export function hasNewBrowserFormValidation(
  before: BrowserFormProgressState,
  after: BrowserFormProgressState
): boolean {
  return after.invalidControlIds.some((identity) => !before.invalidControlIds.includes(identity)) ||
    after.alertFingerprints.some((fingerprint) => !before.alertFingerprints.includes(fingerprint));
}

export function hasBrowserFormAdvanced(
  before: BrowserFormProgressState,
  after: BrowserFormProgressState
): boolean {
  return !hasNewBrowserFormValidation(before, after) && (
    before.url !== after.url ||
    before.stepFingerprint !== after.stepFingerprint ||
    before.controlFingerprint !== after.controlFingerprint
  );
}

async function inspectBrowserFormProgress(page: BrowserPage): Promise<BrowserFormProgressState> {
  const signals = await page.locator('body').evaluate(() => {
    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      return element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
        style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
        !element.closest('[aria-hidden="true"]');
    };
    const clean = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 180);
    const identity = (element: Element) => {
      const attributes = ['id', 'name', 'role', 'autocomplete', 'aria-label', 'aria-labelledby', 'aria-current', 'aria-selected',
        'data-testid', 'data-automation-id', 'data-field-id'];
      return [element.tagName.toLowerCase(), ...attributes.map((name) => element.getAttribute(name) ?? '')].join('|');
    };
    const controls = Array.from(document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, [role="combobox"], [role="radio"], [role="checkbox"]'
    )).filter(visible).map((element, index) => identity(element) + '|' + index);
    const steps = Array.from(document.querySelectorAll(
      '[aria-current="step"], [aria-current="page"], [data-testid*="step"], [data-automation-id*="step"], h1, h2, [role="heading"]'
    )).filter(visible).slice(0, 12).map((element) =>
      identity(element) + '|' + clean(element.textContent ?? '')
    );
    const invalid = Array.from(document.querySelectorAll(
      'input:invalid, textarea:invalid, select:invalid, [aria-invalid="true"]'
    )).filter(visible).map((element, index) => identity(element) + '|' + index);
    const alerts = Array.from(document.querySelectorAll(
      '[role="alert"], [aria-live], [data-field-error], .error, .error-message, .field-error'
    )).filter(visible).map((element, index) =>
      identity(element) + '|' + index + '|' + clean(element.textContent ?? '')
    );
    return { controls, steps, invalid, alerts };
  });
  return {
    url: await page.url(),
    stepFingerprint: createHash('sha256').update(JSON.stringify(signals.steps)).digest('hex'),
    controlFingerprint: createHash('sha256').update(JSON.stringify(signals.controls)).digest('hex'),
    invalidControlIds: signals.invalid.map((identity) => createHash('sha256').update(identity).digest('hex')),
    alertFingerprints: signals.alerts.map((signal) => createHash('sha256').update(signal).digest('hex'))
  };
}

async function collectBrowserValidationErrors(page: BrowserPage, provider: BrowserProvider): Promise<string[]> {
  const selector = await resolveApplicationFormFieldSelector(page, provider);
  return page.locator(selector + ', [role="alert"], [aria-live], [data-field-error], .error-message, .field-error')
    .evaluateAll((elements) => {
      const visible = (element: Element) => {
        const style = getComputedStyle(element);
        return element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
          style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
          !element.closest('[aria-hidden="true"]');
      };
      const clean = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 220);
      const errors = new Set<string>();
      for (const element of elements) {
        if (!visible(element)) continue;
        const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const isControl = element.matches('input, textarea, select, [role="combobox"]');
        if (!isControl) {
          const message = clean(element.textContent ?? '');
          if (message && errors.size < 12) errors.add(message);
          continue;
        }
        const coordinateSignal = [element.getAttribute('name'), (element as HTMLElement).id,
          element.getAttribute('aria-label'), element.getAttribute('placeholder')]
          .filter(Boolean).join(' ').toLowerCase().replace(/[^a-z]+/g, '');
        if (coordinateSignal.endsWith('longitude') || coordinateSignal.endsWith('latitude')) continue;
        const role = element.getAttribute('role') ?? '';
        const container = role === 'combobox'
          ? element.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]')
          : null;
        const selectedValue = role === 'combobox'
          ? Array.from(container?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
              .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ')
          : '';
        const hiddenRequiredInput = role === 'combobox'
          ? container?.querySelector('input[required][aria-hidden="true"]') as HTMLInputElement | null
          : null;
        const effectiveValue = role === 'combobox'
          ? selectedValue || hiddenRequiredInput?.value?.trim() || ''
          : String(control.value ?? '').trim();
        const required = control.required || control.getAttribute('aria-required') === 'true' ||
          control.getAttribute('data-required') === 'true' || Boolean(hiddenRequiredInput?.required);
        const hiddenRequiredInvalid = Boolean(hiddenRequiredInput && (
          hiddenRequiredInput.getAttribute('aria-invalid') === 'true' || !hiddenRequiredInput.checkValidity()
        ));
        const nativeInvalid = role !== 'combobox' && element.matches('input, textarea, select')
          ? !control.checkValidity()
          : false;
        const invalid = control.getAttribute('aria-invalid') === 'true' || hiddenRequiredInvalid || nativeInvalid;
        if (!invalid && !(required && !effectiveValue)) continue;

        const group = element.closest('fieldset, [role="group"]');
        const fieldContainer = element.closest('[data-automation-id="formField"], .field, .form-field, [data-testid="field"], [data-test="field"], [data-field]');
        const labelledBy = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
        const label = clean([
          ...Array.from(control.labels ?? []).map((item) => item.textContent ?? ''),
          labelledBy,
          element.getAttribute('aria-label') ?? '',
          group?.querySelector('legend')?.textContent ?? group?.getAttribute('aria-label') ?? '',
          fieldContainer?.querySelector('label, legend, [data-automation-id="label"], [data-testid="label"]')?.textContent ?? '',
          element.getAttribute('placeholder') ?? ''
        ].filter(Boolean).join(' ')) || 'Required field';
        const normalizedControlName = [control.getAttribute('name'), control.id, label]
          .filter(Boolean).join(' ').toLowerCase().replace(/[^a-z]+/g, '');
        if (normalizedControlName.endsWith('longitude') || normalizedControlName.endsWith('latitude')) continue;
        const describedBy = (element.getAttribute('aria-errormessage') ?? '') + ' ' +
          (element.getAttribute('aria-describedby') ?? '');
        const describedErrors = describedBy.trim().split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .filter(Boolean);
        const nearbyErrors = Array.from(fieldContainer?.querySelectorAll('[role="alert"], [aria-live], .error, .error-message, [data-field-error]') ?? [])
          .filter(visible).map((item) => item.textContent ?? '');
        const nativeMessage = 'validationMessage' in control ? control.validationMessage : '';
        const message = clean([...describedErrors, ...nearbyErrors, nativeMessage].filter(Boolean).join(' ')) ||
          (required ? 'This required field is incomplete.' : 'The employer rejected this field.');
        if (errors.size < 12) errors.add(label + ': ' + message);
      }
      return [...errors].slice(0, 12);
    });
}
export interface BrowserFormCheckpointControlIdentity {
  index: number;
  tagName: string;
  type: string;
  name: string;
  id: string;
  autocomplete: string;
  label: string;
  required: boolean;
  answered: boolean;
}

export function createBrowserFormCheckpointHash(
  path: string,
  controls: readonly BrowserFormCheckpointControlIdentity[]
): string {
  return createHash('sha256').update(JSON.stringify({ path, controls })).digest('hex');
}

export async function getApplicationFormCheckpointHashForSession(applicationId: string, runtime: BrowserProgressRuntime): Promise<string> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) ||
      !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before reading its form checkpoint.', 409);
  }
  await runtime.requireRunningBrowserSession(session);
  const pageUrl = new URL(await session.page.url());
  if (!isPermittedBrowserRequestUrl(pageUrl.href, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on the permitted host.', 403);
  }
  const fieldSelector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const controls = await session.page.locator(fieldSelector).evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      if (!['input', 'textarea', 'select'].includes(tagName) ||
          (control instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'reset', 'image', 'password', 'file'].includes(type)) ||
          control.disabled || control.getClientRects().length === 0 ||
          getComputedStyle(control).visibility === 'hidden' || getComputedStyle(control).display === 'none' ||
          control.getAttribute('aria-hidden') === 'true' || control.closest('[aria-hidden="true"]')) return [];
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '').join(' ');
      return [{
        index,
        tagName,
        type,
        name: (control.getAttribute('name') ?? '').slice(0, 160),
        id: control.id.slice(0, 160),
        autocomplete: (control.getAttribute('autocomplete') ?? '').slice(0, 80),
        label: labels.replace(/\s+/g, ' ').trim().slice(0, 200),
        required: control.required || control.getAttribute('aria-required') === 'true',
        answered: control instanceof HTMLInputElement && ['checkbox', 'radio'].includes(type)
          ? control.checked
          : control instanceof HTMLSelectElement
            ? Array.from(control.selectedOptions).some((option) => option.value.trim().length > 0)
            : control.value.trim().length > 0
      }];
    }).slice(0, 500)
  );
  pageUrl.hash = '';
  return createBrowserFormCheckpointHash(pageUrl.pathname, controls);
}

export async function advanceApplicationFormStepForSession(applicationId: string, runtime: BrowserProgressRuntime): Promise<{
  advanced: boolean;
  missingFields: string[];
  validationErrors: string[];
}> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before advancing the application.', 409);
  }
  await runtime.requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on the permitted host.', 403);
  }

  const pageInspection = await session.page.inspect();
  const pageControls = await getBrowserPageControlSignals(session.page, session.details.provider);
  const pageKind = classifyBrowserPageKind(pageInspection, pageControls);
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application step page classified', {
    provider: session.details.provider,
    pageKind,
    controls: pageControls.length,
    hasMainDocumentStatus: pageInspection.httpStatus !== null
  });
  if (pageKind !== 'application_form') {
    if (pageKind === 'verification') throw new BrowserAssistanceError('Complete the employer verification manually before continuing.', 423);
    if (pageKind === 'email_verification') throw new BrowserAssistanceError('Complete the employer email verification in the visible browser, then continue Auto Apply.', 423);
    if (pageKind === 'session_expired') throw new BrowserAssistanceError('The employer session expired. Sign in again in the visible browser, then continue Auto Apply.', 423);
    if (pageKind === 'already_applied') throw new BrowserAssistanceError('The employer indicates that an application already exists. Maxer will not submit again.', 409);
    if (pageKind === 'login' || pageKind === 'account_creation') throw new BrowserAssistanceError('Complete the employer sign-in or account creation in the visible browser, then continue Auto Apply.', 423);
    if (pageKind === 'closed_posting') throw new BrowserAssistanceError('This employer posting is closed or no longer accepting applications.', 410);
    if (pageKind === 'confirmation') throw new BrowserAssistanceError('The employer page shows an application confirmation. Maxer will not submit again.', 409);
    if (pageKind === 'error') throw new BrowserAssistanceError('The employer application page returned a server error.', 502);
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'no application form detected; refusing to advance', { provider: session.details.provider, pageKind }, 'warn');
    return { advanced: false, missingFields: [], validationErrors: [] };
  }
  const selector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const rawFields = await session.page.locator(selector).evaluateAll((elements) =>
    elements.flatMap((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      if (!['input', 'textarea', 'select'].includes(tagName) ||
          (control instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'reset', 'image', 'password'].includes(type)) ||
          control.disabled || ((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.readOnly) ||
          control.getClientRects().length === 0 || getComputedStyle(control).visibility === 'hidden' ||
          getComputedStyle(control).display === 'none' || control.getAttribute('aria-hidden') === 'true' || control.closest('[aria-hidden="true"]')) return [];
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const labelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const container = control.closest('[data-automation-id="formField"], .field, .form-field, [data-testid="field"], [data-test="field"], [data-field]');
      const containerControls = container
        ? Array.from(container.querySelectorAll('input:not([type="hidden"]), textarea, select')).filter((item) =>
            item.getClientRects().length > 0 &&
            getComputedStyle(item).visibility !== 'hidden' &&
            getComputedStyle(item).display !== 'none' &&
            item.getAttribute('aria-hidden') !== 'true' && !item.closest('[aria-hidden="true"]'))
        : [];
      const isChoice = type === 'radio' || type === 'checkbox';
      const controlName = control.getAttribute('name') ?? '';
      const choiceGroup = isChoice && containerControls.length > 1 &&
        containerControls.every((item) => {
          const candidate = item as HTMLInputElement;
          return candidate.type === type && candidate.name === controlName;
        });
      const containerLabel = container && (containerControls.length === 1 || choiceGroup)
        ? container.querySelector('label, legend, [data-automation-id="label"], [data-testid="label"]')?.textContent ?? ''
        : '';
      // oxlint-disable-next-line eslint/no-underscore-dangle -- stable name of the injected browser-page bridge.
      const fieldMetadata = window.__maxerBrowserPageHelpers?.extractFieldMetadata(control);
      const role = control.getAttribute('role') ?? '';
      const selectedValue = role === 'combobox' ? Array.from(control.closest('[class*="select__container"]')?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"]') ?? [])
          .map((item) => (item.textContent ?? '').trim()).filter(Boolean).join(', ') : '';
      const hiddenRequiredInput = role === 'combobox'
        ? control.closest('[class*="select__container"]')?.querySelector('input[required][aria-hidden="true"]') as HTMLInputElement | null
        : null;
      const rawLabel = fieldMetadata?.label || (isChoice ? groupLabel || containerLabel : '') ||
        labels.join(' ') || control.getAttribute('aria-label') || labelledBy ||
        containerLabel || control.getAttribute('placeholder') || control.getAttribute('name') || control.id;
      const label = (rawLabel || (control.required || control.getAttribute('aria-required') === 'true'
        ? 'Unlabeled required field (' + type + ')'
        : 'Unlabeled field (' + type + ')'))
        .replace(/\s+/g, ' ').trim().slice(0, 200);
      const coordinateSignal = [control.getAttribute('name'), control.id, label]
        .filter(Boolean).join(' ').toLowerCase().replace(/[^a-z]+/g, '');
      if (coordinateSignal.endsWith('longitude') || coordinateSignal.endsWith('latitude')) return [];
      return [{
        label,
        name: control.getAttribute('name') || group?.id || control.id,
        type,
        role,
        groupLabel: fieldMetadata?.groupLabel || groupLabel || containerLabel,
        required: fieldMetadata?.required || control.required || control.getAttribute('aria-required') === 'true',
        valid: control.checkValidity() && (!hiddenRequiredInput || hiddenRequiredInput.checkValidity()) &&
          control.getAttribute('aria-invalid') !== 'true',
        answered: control instanceof HTMLInputElement && ['radio', 'checkbox'].includes(type)
          ? control.checked
          : type === 'file'
            ? control instanceof HTMLInputElement && (control.files?.length ?? 0) > 0
            : role === 'combobox' ? Boolean(selectedValue) : control.value.trim().length > 0
      }];
    })
  );
  const fields = rawFields.map((field) => ({ ...field, label: cleanBrowserLabel(field.label), groupLabel: cleanBrowserLabel(field.groupLabel) }));
  const missing = new Set<string>();
  const choiceGroups = new Map<string, { type: string; required: boolean; answered: boolean; valid: boolean; label: string }>();
  for (const field of fields) {
    if (field.type === 'radio' || field.type === 'checkbox') {
      const key = field.type + ':' + (field.name || field.label) + ':' + field.label;
      const group = choiceGroups.get(key) ?? {
        type: field.type, required: false, answered: false, valid: false, label: field.label
      };
      group.required ||= field.required;
      group.answered ||= field.answered;
      group.valid ||= field.valid;
      choiceGroups.set(key, group);
    } else if (field.required && (!field.answered || !field.valid)) {
      missing.add(field.label);
    }
  }
  for (const group of choiceGroups.values()) {
    const missingChoice = group.type === 'checkbox'
      ? !group.answered
      : !group.answered || !group.valid;
    if (group.required && missingChoice) missing.add(group.label);
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form fields inspected', { provider: session.details.provider, fields: fields.length, missingRequired: missing.size });
  if (missing.size) return { advanced: false, missingFields: [...missing], validationErrors: await collectBrowserValidationErrors(session.page, session.details.provider) };

  const buttons = await session.page.locator('button, input[type="submit"], [role="button"]').evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLElement | HTMLInputElement;
      if (control.getClientRects().length === 0 ||
          getComputedStyle(control).visibility === 'hidden' ||
          control.getAttribute('aria-disabled') === 'true' ||
          (control instanceof HTMLButtonElement && control.disabled) ||
          (control instanceof HTMLInputElement && control.disabled)) return [];
      const form = control.closest('form');
      const applicationRoot = form ?? control.closest(
        '[data-automation-id*="application"], [data-testid*="application"], [data-test*="application"], [class*="application"], main, [role="main"]'
      ) ?? document.body;
      const formSignal = [
        form?.id, form?.getAttribute('name'), form?.className, form?.getAttribute('action'),
        applicationRoot.id, applicationRoot.getAttribute('data-automation-id'),
        applicationRoot.getAttribute('data-testid'), applicationRoot.getAttribute('class')
      ].filter(Boolean).join(' ');
      const hasApplicationContext = Boolean(form?.querySelector('input[type="file"]')) ||
        /\b(application|candidate|job application)\b/i.test(formSignal) ||
        Array.from(applicationRoot.querySelectorAll('input, textarea, select')).filter((field) => {
          if ((field as HTMLInputElement).disabled || field.getClientRects().length === 0) return false;
          const label = [
            ...Array.from((field as HTMLInputElement).labels ?? []).map((item) => item.textContent ?? ''),
            field.getAttribute('aria-label') ?? '',
            field.getAttribute('placeholder') ?? '',
            field.getAttribute('name') ?? '',
            (field as HTMLElement).id
          ].join(' ').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
          return /\b(first name|last name|given name|family name|email|phone|resume|cover letter|work authorization|years of experience)\b/i.test(label);
        }).length >= 2;
      if (!hasApplicationContext) return [];
      const label = (control instanceof HTMLInputElement ? control.value : control.innerText || control.getAttribute('aria-label') || '')
        .replace(/\s+/g, ' ').trim();
      if (!/^(?:next|next step|continue|continue to next step|continue to next section|save and continue|review|review application|review your application|continue to review)$/i.test(label)) return [];
      return [{ index, label }];
    })
  );
  if (!buttons.length) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'no supported form progression control found', { provider: session.details.provider, fields: fields.length }, 'warn');
    return { advanced: false, missingFields: [], validationErrors: [] };
  }
  const longestLabel = Math.max(...buttons.map((button) => button.label.length));
  const best = buttons.filter((button) => button.label.length === longestLabel);
  const [selectedButton] = best;
  if (best.length !== 1 || !selectedButton) return { advanced: false, missingFields: [], validationErrors: [] };
  const beforeInspection = await session.page.inspect();
  const beforeProgress = await inspectBrowserFormProgress(session.page);
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'advancing application form', { provider: session.details.provider, buttons: buttons.length });
  await session.page.locator('button, input[type="submit"], [role="button"]').nth(selectedButton.index)
    .click({ timeout: 2000 });
  let afterInspection = beforeInspection;
  let afterProgress = beforeProgress;
  let newValidationDetected = false;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await runtime.requireRunningBrowserSession(session);
    afterInspection = await session.page.inspect();
    afterProgress = await inspectBrowserFormProgress(session.page);
    newValidationDetected = hasNewBrowserFormValidation(beforeProgress, afterProgress);
    if (newValidationDetected || hasBrowserFormAdvanced(beforeProgress, afterProgress)) break;
  }
  if (!isPermittedBrowserRequestUrl(afterInspection.url, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer form moved outside the permitted host. Automation stopped.', 403);
  }
  const advanced = hasBrowserFormAdvanced(beforeProgress, afterProgress);
  if (!advanced) {
    const validationErrors = await collectBrowserValidationErrors(session.page, session.details.provider);
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form did not advance', {
      provider: session.details.provider,
      fields: fields.length,
      validationErrorCount: validationErrors.length
    }, 'warn');
    return { advanced: false, missingFields: [], validationErrors };
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form advanced', { provider: session.details.provider });
  return { advanced: true, missingFields: [], validationErrors: [] };
}

