import { BrowserAssistanceError } from './browser-assistance-errors.js';
import type { BrowserPage, BrowserDriverSession, BrowserProvider } from './browser-driver.js';

interface BrowserCredentialSession {
  details: { applicationId: string; provider: BrowserProvider; host: string };
  page: BrowserPage;
  driverSession: Pick<BrowserDriverSession, 'isConnected'>;
}

export interface BrowserCredentialRuntime {
  getSession(): BrowserCredentialSession | null;
  getTarget(applicationId: string): { host: string } | null;
  requireRunningBrowserSession(session: BrowserCredentialSession): Promise<void>;
  isPermittedBrowserRequestUrl(value: string, provider: BrowserProvider, expectedHost: string): boolean;
}

export async function handoffExternalCredentialToActiveBrowserForSession(
  expectedHost: string,
  credential: { username: string | null; password: string },
  runtime: BrowserCredentialRuntime
): Promise<{ usernameFilled: boolean; passwordFilled: boolean; host: string }> {
  const session = runtime.getSession();
  if (!session || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the visible assisted browser for this application before handing off credentials.', 409);
  }
  const applicationId = session.details.applicationId;
  const target = runtime.getTarget(applicationId);
  let currentUrl: URL;
  try { currentUrl = new URL(await session.page.url()); } catch { throw new BrowserAssistanceError('The active browser page is not a valid destination.', 409); }
  if (!target || target.host !== expectedHost || session.details.host !== expectedHost ||
      currentUrl.protocol !== 'https:' || currentUrl.hostname.toLowerCase() !== expectedHost ||
      !runtime.isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('Credential handoff was blocked because the active page does not exactly match the linked password-manager URL.', 403);
  }
  await runtime.requireRunningBrowserSession(session);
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
  const username = credential.username;
  if (username) {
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
    const [usernameCandidate] = usernameCandidates;
    if (usernameCandidates.length === 1 && usernameCandidate && !usernameCandidate.value.trim()) {
      usernameFieldIndex = usernameCandidate.index;
    }
  }

  if (usernameFieldIndex !== null && username) {
    await session.page.locator('input:visible').nth(usernameFieldIndex).fill(username, { timeout: 2500 });
  }
  await passwordField.fill(credential.password, { timeout: 2500 });
  return { usernameFilled: usernameFieldIndex !== null, passwordFilled: true, host: expectedHost };
}
