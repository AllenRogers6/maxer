import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { BrowserWorkerEventChannel, type BrowserWorkerEventHandlers } from './browser-worker-events.js';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserChannel } from '../browser-channel.js';
import { chromium, type Browser, type BrowserServer, type Dialog, type Locator, type Page } from 'playwright';
import { installBrowserPageHelpers } from './browser-page-helpers.js';
import { recordDiagnostic, recordException } from './diagnostics.js';
import { getDataDirectory } from './db/index.js';
import { loadBrowserProfileSnapshot, restoreNodriverBrowserProfile, saveBrowserProfileSnapshot, saveNodriverBrowserProfile } from './browser-profiles.js';
import { isApplicationAdapterHost, type ApplicationAdapterId } from '../application-adapters.js';
import { isPublicHostname } from './public-address.js';
import { createBrowserEgressProxy, probeLocalTorSocks } from './browser-egress-proxy.js';
import { serializeAdapterSubmissionByProvider } from './application-adapter-contracts.js';
import {
  compareSubmissionPayloadRequest,
  createSubmissionPayloadSnapshotFromRequest,
  isLikelyFinalApplicationApiPath,
  type CapturedSubmissionPayload,
  type SubmissionPayloadSnapshot
} from './application-submission-payload.js';

export type BrowserDriverName = 'playwright' | 'nodriver';
export type BrowserProvider = ApplicationAdapterId;

export interface BrowserPageInspection {
  url: string;
  title: string;
  text: string;
  httpStatus: number | null;
  geocodingNetworkIssues?: string[];
  applicationFormVisible?: boolean;
  submissionResponseStatus?: number | null;
  verificationSignals?: {
    captchaChallengeVisible: boolean;
    otpInputVisible: boolean;
  };
}

export interface BrowserUploadNetworkDiagnostic {
  host: string;
  routeClass: string;
  method: string;
  resourceType: string;
  phase: 'request' | 'response' | 'failed';
  status: number | null;
  responseErrorCategory: string | null;
  failureCode: string | null;
  requestBytes: number | null;
  responseBytes: number | null;
  requestMime: string;
  responseMime: string;
}

interface BrowserUploadRequestSnapshot {
  host: string;
  routeClass: string;
  method: string;
  resourceType: string;
  requestBytes: number | null;
  requestMime: string;
}

interface BrowserUploadDiagnosticState {
  active: boolean;
  events: BrowserUploadNetworkDiagnostic[];
  requests: Map<import('playwright').Request, BrowserUploadRequestSnapshot>;
}

export interface BrowserSubmissionPayloadGateStatus {
  supported: boolean;
  available: boolean;
  reason: string | null;
}

export interface BrowserSubmissionPayloadGateResult {
  status: 'matched' | 'captured' | 'rejected' | 'uncertain';
  reason: string | null;
}

export interface BrowserLocator {
  count(): Promise<number>;
  first(): BrowserLocator;
  nth(index: number): BrowserLocator;
  evaluate<R>(callback: (element: Element) => R): Promise<R>;
  evaluateAll<R, A = undefined>(callback: (elements: Element[], argument?: A) => R, argument?: A): Promise<R>;
  click(options?: { timeout?: number }): Promise<void>;
  inputValue(options?: { timeout?: number }): Promise<string>;
  isVisible(): Promise<boolean>;
  isEnabled(): Promise<boolean>;
  isDisabled(): Promise<boolean>;
  fill(value: string, options?: { timeout?: number; expectedCurrentValue?: string }): Promise<void>;
  pressSequentially(value: string, options?: { timeout?: number }): Promise<void>;
  press(key: string, options?: { timeout?: number }): Promise<void>;
  selectOption(value: string | string[], options?: { timeout?: number }): Promise<void>;
  setInputFiles(paths: string[]): Promise<void>;
}

export interface BrowserPage {
  url(): Promise<string>;
  isClosed(): Promise<boolean>;
  onNavigation?(listener: () => void): () => void;
  onRelevantResponse?(listener: (status: number) => void): () => void;
  locator(selector: string): BrowserLocator;
  inspect(): Promise<BrowserPageInspection>;
  startUploadDiagnostics?(): void;
  stopUploadDiagnostics?(): BrowserUploadNetworkDiagnostic[];
  getSubmissionPayloadGateStatus(): BrowserSubmissionPayloadGateStatus;
  getMutationVersion?(): Promise<string | null>;
  captureSubmissionPayload(selector: string, index: number): Promise<CapturedSubmissionPayload | null>;
  armSubmissionPayloadGate(snapshot: SubmissionPayloadSnapshot, secretHex: string): Promise<void>;
  armSubmissionPayloadCapture(secretHex: string): Promise<void>;
  waitForSubmissionPayloadGate(timeoutMs: number): Promise<BrowserSubmissionPayloadGateResult>;
  getCapturedSubmissionPayloadSnapshot(): SubmissionPayloadSnapshot | null;
  navigate(url: string): Promise<void>;
  waitForSubmissionUiChange(beforeUrl: string, beforeText: string, timeoutMs: number): Promise<void>;
  scrollTo(x: number, y: number): Promise<void>;
  close(): Promise<void>;
}

export interface BrowserDriverSession {
  page: BrowserPage;
  isConnected(): Promise<boolean>;
  isPaused(): Promise<boolean>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  close(): Promise<void>;
}

export interface BrowserDriverAttention {
  kind: 'javascript_dialog';
  message: string;
  detectedAt: string;
}

export interface BrowserDriver {
  readonly name: BrowserDriverName;
  start(sessionId: string, url: string, provider: BrowserProvider, profileAccountId?: string, headless?: boolean, expectedHost?: string, onAttention?: (attention: BrowserDriverAttention) => void, browserChannel?: BrowserChannel, browserTorEnabled?: boolean, browserTorPort?: number): Promise<BrowserDriverSession>;
}

export type BrowserDriverStartupErrorCode =
  | 'BROWSER_NOT_INSTALLED'
  | 'BROWSER_DISPLAY_UNAVAILABLE'
  | 'BROWSER_SYSTEM_DEPENDENCY_MISSING'
  | 'BROWSER_NETWORK_FILTER_FAILED'
  | 'BROWSER_TOR_UNAVAILABLE'
  | 'BROWSER_TOR_UNSUPPORTED_DRIVER'
  | 'BROWSER_START_FAILED';

export class BrowserDriverStartupError extends Error {
  constructor(message: string, readonly code: BrowserDriverStartupErrorCode) {
    super(message);
    this.name = 'BrowserDriverStartupError';
  }
}

export type BrowserServerCloseResult = 'closed' | 'killed';

async function waitForBrowserCleanup(task: Promise<unknown>, timeoutMs: number): Promise<void> {
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      task,
      new Promise<void>((resolve) => { timeoutHandle = setTimeout(resolve, timeoutMs); })
    ]);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}

export async function closePlaywrightBrowserServer(
  server: Pick<BrowserServer, 'close' | 'kill'>,
  timeoutMs = 5000
): Promise<BrowserServerCloseResult> {
  const timeout = Number.isFinite(timeoutMs) ? Math.max(1, Math.min(30_000, Math.floor(timeoutMs))) : 5000;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      server.close(),
      new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error('Browser shutdown timed out.')), timeout);
      })
    ]);
    return 'closed';
  } catch {
    await server.kill();
    return 'killed';
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}

export function classifyBrowserStartupError(
  error: unknown,
  channel: BrowserChannel,
  headless: boolean
): { code: BrowserDriverStartupErrorCode; message: string } {
  const detail = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (/missing.*shared librar|error while loading shared librar|\.so(?:[:.]|\s|$)|dll load failed/.test(detail)) {
    return {
      code: 'BROWSER_SYSTEM_DEPENDENCY_MISSING',
      message: 'The selected browser is missing an operating-system dependency. On Linux, run "npx playwright install-deps chromium" from the Maxer project directory, install any reported system package, and retry.'
    };
  }
  if (!headless && /no usable sandbox|no x server|missing x server|cannot open display|display.*not set|wayland.*not set|failed to connect to.*display/.test(detail)) {
    return {
      code: 'BROWSER_DISPLAY_UNAVAILABLE',
      message: 'A graphical desktop session is not available. Start Maxer from your desktop session or enable headless browser sessions in Settings → Preferences → Application preparation.'
    };
  }
  if (/econnrefused|err_proxy_connection_failed|proxy.*(?:refused|unavailable|failed)|tunnel connection failed/.test(detail)) {
    return {
      code: 'BROWSER_NETWORK_FILTER_FAILED',
      message: 'Maxer could not start its restricted browser network filter. Check that local loopback connections are available and restart Maxer. Requests to unapproved hosts remain blocked.'
    };
  }
  if (/executable.*(?:does(?: not|n\u0027t) exist|not found)|(?:distribution|browser executable).*not found(?: at)?|failed to launch.*(?:chrome|chromium|msedge)|spawn.*enoent/.test(detail)) {
    if (channel === 'chrome') {
      return {
        code: 'BROWSER_NOT_INSTALLED',
        message: 'Google Chrome could not be found. Install Google Chrome for this user, or select Playwright-managed Chromium in Settings → Preferences → Application preparation.'
      };
    }
    if (channel === 'msedge') {
      return {
        code: 'BROWSER_NOT_INSTALLED',
        message: 'Microsoft Edge could not be found. Install Microsoft Edge for this user, or select Playwright-managed Chromium in Settings → Preferences → Application preparation.'
      };
    }
    return {
      code: 'BROWSER_NOT_INSTALLED',
      message: 'Playwright-managed Chromium is not installed. From the Maxer project directory, run "npx playwright install chromium", then restart Maxer.'
    };
  }
  const browserName = channel === 'chrome' ? 'Google Chrome' : channel === 'msedge' ? 'Microsoft Edge' : 'Playwright-managed Chromium';
  return {
    code: 'BROWSER_START_FAILED',
    message: browserName + ' could not start. Confirm it is installed and available to the current user, then check Settings → Preferences → Application preparation → Browser debugger for the recorded startup error.'
  };
}

const AUXILIARY_HOSTS = new Set([
  'www.google.com', 'www.gstatic.com', 'www.recaptcha.net', 'recaptcha.net',
  'www.hcaptcha.com', 'hcaptcha.com'
]);
const GREENHOUSE_GEOCODING_HOST = 'api-geocode-earth-proxy.greenhouse.io';

const GREENHOUSE_STATIC_HOST = 'job-boards.cdn.greenhouse.io';
const GREENHOUSE_APPLICATION_FRAME_HOSTS = new Set([
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
  'boards.eu.greenhouse.io',
  'job-boards.eu.greenhouse.io'
]);
const GOOGLE_FONTS_STYLESHEET_HOST = 'fonts.googleapis.com';
const GOOGLE_FONTS_ASSET_HOST = 'fonts.gstatic.com';

export function isPermittedBrowserAssetRequest(
  url: URL,
  provider: BrowserProvider,
  method: string,
  resourceType: string
): boolean {
  if (provider !== 'greenhouse' || url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['GET', 'HEAD'].includes(method.toUpperCase())) return false;
  const type = resourceType.toLowerCase();
  const host = url.hostname.toLowerCase();
  if (host === GREENHOUSE_STATIC_HOST) {
    const staticAssetPath = /^\/assets\/[a-z0-9/_.-]+\.(?:js|mjs|css|woff2?|ttf|otf|svg|png|jpe?g|webp|gif)$/i.test(url.pathname) &&
      !/(?:^|\/)\.\.(?:\/|$)/.test(url.pathname);
    return ['script', 'stylesheet', 'image', 'font'].includes(type) ||
      (type === 'fetch' && staticAssetPath && !url.search && !url.hash);
  }
  if (host === GOOGLE_FONTS_STYLESHEET_HOST) return type === 'stylesheet';
  if (host === GOOGLE_FONTS_ASSET_HOST) return type === 'font';
  return false;
}

export function incrementBlockedBrowserHostCount(
  counts: Map<string, number>,
  hostname: string
): { host: string; count: number; shouldRecord: boolean } | null {
  const host = hostname.toLowerCase().replace(/[^a-z0-9.-]/g, '').slice(0, 180);
  if (!host || (!counts.has(host) && counts.size >= 100)) return null;
  const count = (counts.get(host) ?? 0) + 1;
  counts.set(host, count);
  return { host, count, shouldRecord: count === 1 || count % 10 === 0 };
}
const AUXILIARY_POST_HOSTS = new Set(['www.google.com', 'www.recaptcha.net', 'recaptcha.net', 'www.hcaptcha.com', 'hcaptcha.com']);

export function getBrowserDriverName(): BrowserDriverName {
  const value = (process.env.MAXER_BROWSER_DRIVER ?? 'playwright').trim().toLowerCase();
  if (value !== 'playwright' && value !== 'nodriver') {
    throw new Error('MAXER_BROWSER_DRIVER must be playwright or nodriver.');
  }
  return value;
}

function validateTarget(urlValue: string, provider: BrowserProvider, expectedHost?: string): URL {
  const url = new URL(urlValue);
  const hostname = url.hostname.toLowerCase();
  const allowedHost = Boolean(
    isApplicationAdapterHost(hostname, provider) &&
    (!expectedHost || hostname === expectedHost.toLowerCase())
  );
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowedHost) {
    throw new Error('The browser destination is not permitted.');
  }
  return url;
}

export function isPermittedApplicationFrameUrl(value: string, provider: BrowserProvider, expectedHost: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const expected = expectedHost.toLowerCase();
    const sameHost = host === expected;
    const trustedGreenhousePeer = provider === 'greenhouse' &&
      GREENHOUSE_APPLICATION_FRAME_HOSTS.has(host) &&
      GREENHOUSE_APPLICATION_FRAME_HOSTS.has(expected);
    return url.protocol === 'https:' &&
      !url.username && !url.password && !url.port &&
      (sameHost || trustedGreenhousePeer) &&
      isPermittedDriverHost(host, provider, expectedHost);
  } catch {
    return false;
  }
}

export function isSameOriginSubmissionFrame(frameUrlValue: string, submissionUrlValue: string): boolean {
  try {
    const frameUrl = new URL(frameUrlValue);
    const submissionUrl = new URL(submissionUrlValue);
    return frameUrl.protocol === 'https:' && submissionUrl.protocol === 'https:' &&
      !frameUrl.username && !frameUrl.password && !frameUrl.port &&
      frameUrl.origin === submissionUrl.origin;
  } catch {
    return false;
  }
}

export function isPermittedDriverHost(hostname: string, provider: BrowserProvider, expectedHost?: string): boolean {
  const host = hostname.toLowerCase();
  if (AUXILIARY_HOSTS.has(host) || (provider === 'greenhouse' && host === GREENHOUSE_GEOCODING_HOST)) return true;
  if (provider === 'custom') return Boolean(expectedHost && host === expectedHost.toLowerCase() && isApplicationAdapterHost(host, 'custom'));
  if (expectedHost && host !== expectedHost.toLowerCase()) {
    const trustedGreenhousePeer = provider === 'greenhouse' &&
      GREENHOUSE_APPLICATION_FRAME_HOSTS.has(host) &&
      GREENHOUSE_APPLICATION_FRAME_HOSTS.has(expectedHost.toLowerCase());
    if (!trustedGreenhousePeer) return false;
  }
  return isApplicationAdapterHost(host, provider);
}

class PlaywrightLocator implements BrowserLocator {
  constructor(private readonly locator: Locator, private readonly assertActive: () => void = () => undefined) {}
  count(): Promise<number> { this.assertActive(); return this.locator.count(); }
  first(): BrowserLocator { this.assertActive(); return new PlaywrightLocator(this.locator.first(), this.assertActive); }
  nth(index: number): BrowserLocator { this.assertActive(); return new PlaywrightLocator(this.locator.nth(index), this.assertActive); }
  evaluate<R>(callback: (element: Element) => R): Promise<R> {
    this.assertActive();
    return this.locator.evaluate(callback as never) as Promise<R>;
  }
  evaluateAll<R, A = undefined>(callback: (elements: Element[], argument?: A) => R, argument?: A): Promise<R> {
    this.assertActive();
    return this.locator.evaluateAll(callback as never, argument as never) as Promise<R>;
  }
  click(options?: { timeout?: number }): Promise<void> { this.assertActive(); return this.locator.click(options); }
  async inputValue(options?: { timeout?: number }): Promise<string> {
    this.assertActive();
    try { return await this.locator.inputValue(options); }
    catch {
      return this.locator.evaluate((element) => {
        if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
            element instanceof HTMLSelectElement) return element.value;
        const control = element as HTMLElement;
        const role = control.getAttribute('role') ?? '';
        if (control.isContentEditable || ['textbox', 'searchbox', 'spinbutton'].includes(role)) {
          return control.getAttribute('aria-valuetext') || control.getAttribute('aria-valuenow') ||
            (control.innerText || control.textContent || '');
        }
        return '';
      });
    }
  }
  isVisible(): Promise<boolean> { this.assertActive(); return this.locator.isVisible(); }
  isEnabled(): Promise<boolean> { this.assertActive(); return this.locator.isEnabled(); }
  isDisabled(): Promise<boolean> { this.assertActive(); return this.locator.isDisabled(); }
  async fill(value: string, options?: { timeout?: number; expectedCurrentValue?: string }): Promise<void> {
    this.assertActive();
    const { expectedCurrentValue, ...fillOptions } = options ?? {};
    if (Buffer.byteLength(value, 'utf8') > 8192) throw new Error('The browser field value is too large.');
    const state = await this.locator.evaluate((element) => {
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        return { kind: 'native', value: element.value };
      }
      const control = element as HTMLElement;
      const role = control.getAttribute('role') ?? '';
      if (control.isContentEditable) return { kind: 'editable', value: control.innerText || control.textContent || '' };
      if (['textbox', 'searchbox', 'spinbutton'].includes(role)) {
        return {
          kind: 'aria',
          value: control.getAttribute('aria-valuetext') || control.getAttribute('aria-valuenow') ||
            (control.innerText || control.textContent || '')
        };
      }
      return { kind: 'unsupported', value: '' };
    });
    const existingValue = state.value.trim();
    if (expectedCurrentValue !== undefined) {
      if (existingValue !== expectedCurrentValue.trim()) throw new Error('Browser field changed before the confirmed replacement.');
    } else if (existingValue) {
      throw new Error('Refusing to overwrite a populated browser field.');
    }
    if (state.kind === 'native' || state.kind === 'editable') {
      await this.locator.fill(value, fillOptions);
      return;
    }
    if (state.kind !== 'aria') throw new Error('The custom employer control does not support verified text entry.');
    await this.locator.click(fillOptions);
    await this.locator.press('ControlOrMeta+A', fillOptions);
    await this.locator.pressSequentially(value, fillOptions);
  }
  async pressSequentially(value: string, options?: { timeout?: number }): Promise<void> {
    this.assertActive();
    if (!value || Buffer.byteLength(value, 'utf8') > 8192) throw new Error('Invalid browser text input.');
    if ((await this.locator.inputValue(options)).trim()) throw new Error('Refusing to overwrite a populated browser field.');
    await this.locator.pressSequentially(value, options);
  }
  async press(key: string, options?: { timeout?: number }): Promise<void> {
    this.assertActive();
    await this.locator.press(key, options);
  }
  async selectOption(value: string | string[], options?: { timeout?: number }): Promise<void> {
    this.assertActive();
    if ((await this.locator.inputValue(options)).trim()) {
      throw new Error('Refusing to overwrite a populated browser field.');
    }
    await this.locator.selectOption(value, options);
  }
  async setInputFiles(paths: string[]): Promise<void> {
    this.assertActive();
    if (!paths.length || paths.length > 10 || paths.some((path) => typeof path !== 'string' || path.length > 4096)) {
      throw new Error('Choose between one and ten valid document files.');
    }
    await this.locator.waitFor({ state: 'attached', timeout: 5000 });
    const state = await this.locator.evaluate((element) => ({
      isFileInput: element instanceof HTMLInputElement && element.type === 'file',
      disabled: 'disabled' in element && Boolean((element as HTMLInputElement).disabled),
      hasFiles: element instanceof HTMLInputElement && Boolean(element.files?.length)
    }));
    if (!state.isFileInput || state.disabled) throw new Error('The selected employer control is not an enabled file upload field.');
    if (state.hasFiles) throw new Error('The employer upload field already contains files. Existing selections were left unchanged.');
    await this.locator.setInputFiles(paths, { timeout: 15000 });
  }
}

type ActiveSubmissionPayloadGate = {
  snapshot: SubmissionPayloadSnapshot | null;
  secretHex: string;
  captureOnly: boolean;
  capturedSnapshot: SubmissionPayloadSnapshot | null;
  provider: BrowserProvider;
  status: 'pending' | 'allowing' | 'rejecting' | 'matched' | 'captured' | 'rejected' | 'uncertain';
  promise: Promise<BrowserSubmissionPayloadGateResult>;
  resolve: (result: BrowserSubmissionPayloadGateResult) => void;
  result: BrowserSubmissionPayloadGateResult | null;
  resetUrl: string;
  matchedRequest: import('playwright').Request | null;
  responseStatus: number | null;
};

export class PlaywrightSubmissionPayloadGate {
  private active: ActiveSubmissionPayloadGate | null = null;

  status(): BrowserSubmissionPayloadGateStatus {
    if (!this.active) return { supported: true, available: true, reason: null };
    return {
      supported: true,
      available: false,
      reason: this.active.status === 'pending'
        ? this.active.captureOnly
          ? 'Maxer is intercepting one employer API request for review and will block it before transmission.'
          : 'An automatic submission payload check is already active.'
        : this.active.status === 'captured' && this.active.captureOnly && this.active.capturedSnapshot
          ? 'A single employer API payload was captured and blocked. It is awaiting a fresh review and explicit approval.'
          : 'A previous automatic submission attempt locked this page. Reload the employer form before another submission.'
    };
  }

  blockWebSocketMessage(): void {
    const gate = this.active;
    if (!gate || gate.status !== 'pending') return;
    gate.status = 'rejected';
    gate.result = {
      status: 'rejected',
      reason: 'The employer attempted a WebSocket submission while the payload gate was armed. The message was blocked before transmission.'
    };
    gate.resolve(gate.result);
  }

  arm(snapshot: SubmissionPayloadSnapshot, secretHex: string, resetUrl: string, provider: BrowserProvider = 'custom'): void {
    if (this.active && !(this.active.captureOnly && this.active.status === 'captured' && this.active.capturedSnapshot)) {
      throw new Error('The submission payload gate is already locked for this employer page.');
    }
    let settle: ((result: BrowserSubmissionPayloadGateResult) => void) | undefined;
    const promise = new Promise<BrowserSubmissionPayloadGateResult>((finish) => { settle = finish; });
    const resolve = (result: BrowserSubmissionPayloadGateResult) => {
      if (!settle) throw new Error('The browser submission gate could not be resolved.');
      settle(result);
    };
    const normalizedResetUrl = new URL(resetUrl);
    normalizedResetUrl.hash = '';
    this.active = {
      snapshot, secretHex, captureOnly: false, capturedSnapshot: null, provider,
      status: 'pending', promise, resolve, result: null,
      resetUrl: normalizedResetUrl.href,
      matchedRequest: null,
      responseStatus: null
    };
  }

  armCapture(secretHex: string, resetUrl: string, provider: BrowserProvider = 'custom'): void {
    if (this.active) throw new Error('The submission payload gate is already locked for this employer page.');
    if (!/^[a-f0-9]{64}$/i.test(secretHex)) throw new Error('The submission payload verification key is invalid.');
    let settle: ((result: BrowserSubmissionPayloadGateResult) => void) | undefined;
    const promise = new Promise<BrowserSubmissionPayloadGateResult>((finish) => { settle = finish; });
    const resolve = (result: BrowserSubmissionPayloadGateResult) => {
      if (!settle) throw new Error('The browser submission gate could not be resolved.');
      settle(result);
    };
    const normalizedResetUrl = new URL(resetUrl);
    normalizedResetUrl.hash = '';
    this.active = {
      snapshot: null, secretHex, captureOnly: true, capturedSnapshot: null, provider,
      status: 'pending', promise, resolve, result: null,
      resetUrl: normalizedResetUrl.href,
      matchedRequest: null,
      responseStatus: null
    };
  }

  capturedSnapshot(): SubmissionPayloadSnapshot | null {
    return this.active?.captureOnly && this.active.status === 'captured'
      ? this.active.capturedSnapshot
      : null;
  }

  async inspect(route: import('playwright').Route): Promise<'pass' | 'abort' | 'continued'> {
    const gate = this.active;
    if (!gate) return 'pass';
    const request = route.request();
    const method = request.method().toUpperCase();
    const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
    let requestUrl: URL;
    try { requestUrl = new URL(request.url()); }
    catch {
      await this.reject(route, 'The browser attempted an invalid request destination while submission was armed.');
      return 'abort';
    }
    const host = requestUrl.hostname.toLowerCase();
    if (gate.status === 'rejected' && method === 'GET') {
      let isSameFormReload = false;
      try {
        const mainFrameNavigation = request.isNavigationRequest() && request.frame().parentFrame() === null;
        const reloadUrl = new URL(request.url());
        reloadUrl.hash = '';
        isSameFormReload = mainFrameNavigation && reloadUrl.href === gate.resetUrl;
      } catch { /* Reject malformed reload destinations. */ }
      if (isSameFormReload) {
        this.active = null;
        return 'pass';
      }
    }
    if (safeMethods.has(method)) return 'pass';

    const targetUrl = gate.snapshot?.action ?? gate.resetUrl;
    let employerUrl: URL;
    try { employerUrl = new URL(targetUrl); }
    catch {
      await this.reject(route, 'The reviewed employer submission destination is invalid.');
      return 'abort';
    }
    const employerHost = employerUrl.hostname.toLowerCase();
    if (gate.captureOnly) {
      const abortCapture = async (reason: string): Promise<'abort'> => {
        let aborted = true;
        try { await route.abort('blockedbyclient'); } catch { aborted = false; }
        gate.capturedSnapshot = null;
        gate.status = aborted ? 'rejected' : 'uncertain';
        gate.result = {
          status: gate.status,
          reason: aborted
            ? reason
            : 'Maxer could not confirm that the exploratory employer request was blocked. Verify directly with the employer before continuing.'
        };
        gate.resolve(gate.result);
        return 'abort';
      };
      if (gate.status !== 'pending') {
        return abortCapture('More than one employer write occurred during API payload capture. Maxer blocked the additional request and discarded the captured payload. Reload the form and use manual submission.');
      }
      if (host !== employerHost || requestUrl.origin !== employerUrl.origin) {
        return abortCapture('The employer form attempted a write to a different origin. Maxer blocked it and did not capture an API submission payload.');
      }
      if (method !== 'POST') {
        return abortCapture('The employer API form uses an unsupported mutation method. Maxer blocked the request; submit manually.');
      }
      let permittedContext = false;
      try {
        const frame = request.frame();
        permittedContext = frame.parentFrame() === null ||
          isSameOriginSubmissionFrame(frame.url(), gate.resetUrl);
      } catch { /* Requests without an inspected employer frame are not captured. */ }
      if (!permittedContext || !['fetch', 'xhr'].includes(request.resourceType())) {
        return abortCapture('The employer API request did not originate from a permitted page or same-origin application frame. Submit manually.');
      }
      const contentLength = Number(request.headers()['content-length'] ?? 0);
      if (Number.isFinite(contentLength) && contentLength > 120_000_000) {
        return abortCapture('The employer API request exceeds the verification limit. Submit manually.');
      }
      let body: Buffer;
      try { body = request.postDataBuffer() ?? Buffer.alloc(0); }
      catch { return abortCapture('The employer API request body could not be inspected. Submit manually.'); }
      const submissionRequest = {
        url: request.url(),
        method,
        contentType: request.headers()['content-type'] ?? '',
        body
      };
      const snapshot = gate.provider === 'custom'
        ? createSubmissionPayloadSnapshotFromRequest(submissionRequest, gate.secretHex)
        : (() => {
            const serialized = serializeAdapterSubmissionByProvider(gate.provider, {
              documentUrl: gate.resetUrl,
              request: submissionRequest,
              secretHex: gate.secretHex
            });
            return serialized.state === 'capture-validated' ? serialized.snapshot : null;
          })();
      if (!snapshot || (gate.provider === 'custom' && !isLikelyFinalApplicationApiPath(snapshot.action))) {
        return abortCapture('The employer API request does not match a provider-specific final-application contract. No request was sent; submit manually.');
      }
      let aborted = true;
      try { await route.abort('blockedbyclient'); } catch { aborted = false; }
      if (!aborted) {
        gate.status = 'uncertain';
        gate.result = {
          status: 'uncertain',
          reason: 'Maxer could not confirm that the exploratory employer API request was blocked. Verify directly with the employer before continuing.'
        };
        gate.resolve(gate.result);
        return 'abort';
      }
      gate.capturedSnapshot = snapshot;
      gate.status = 'captured';
      gate.result = {
        status: 'captured',
        reason: 'The exact employer API payload was captured and blocked before transmission. Review the current employer form and approve a fresh submission to send the same payload.'
      };
      gate.resolve(gate.result);
      return 'abort';
    }

    if (method === 'POST' && AUXILIARY_POST_HOSTS.has(host) &&
        /^\/recaptcha\/api2\/(?:anchor|reload|userverify|bframe|checksiteconfig)(?:\/|$)/i.test(requestUrl.pathname)) return 'pass';
    if (host !== employerHost) {
      try { await route.abort('blockedbyclient'); }
      catch { /* The unrelated request is already settled. */ }
      return 'abort';
    }
    if (gate.status !== 'pending' || !gate.snapshot) {
      const reason = 'An additional employer write was blocked after the reviewed application request. The outcome is uncertain; verify directly with the employer before retrying.';
      await this.reject(route, reason);
      if (gate.status === 'matched' || gate.status === 'allowing') {
        gate.status = 'uncertain';
        gate.result = { status: 'uncertain', reason };
        gate.resolve(gate.result);
      }
      return 'abort';
    }
    if (method !== 'POST') {
      await this.reject(route, 'Only the exact reviewed HTTPS POST payload is permitted while application submission is armed.');
      return 'abort';
    }

    let isPermittedSubmissionTransport = false;
    try {
      const frame = request.frame();
      const isMainFrame = frame.parentFrame() === null;
      const isPermittedChildFrame = !isMainFrame &&
        isSameOriginSubmissionFrame(frame.url(), gate.snapshot.action);
      const isNavigation = request.isNavigationRequest();
      const resourceType = request.resourceType();
      isPermittedSubmissionTransport = (isMainFrame || isPermittedChildFrame) &&
        (isNavigation || resourceType === 'fetch' || resourceType === 'xhr');
    } catch { /* Reject requests without a main-frame navigation or fetch/XHR context. */ }
    if (!isPermittedSubmissionTransport) {
      await this.reject(route, 'Only a top-level employer form navigation or main-frame fetch/XHR can release the reviewed application payload.');
      return 'abort';
    }

    const contentLength = Number(request.headers()['content-length'] ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 120_000_000) {
      await this.reject(route, 'The outgoing application request exceeds the payload verification limit.');
      return 'abort';
    }
    let body: Buffer;
    try { body = request.postDataBuffer() ?? Buffer.alloc(0); }
    catch {
      await this.reject(route, 'The outgoing application request body could not be inspected.');
      return 'abort';
    }
    const comparison = compareSubmissionPayloadRequest({
      url: request.url(),
      method,
      contentType: request.headers()['content-type'] ?? '',
      body
    }, gate.snapshot, gate.secretHex, gate.provider);
    if (!comparison.matched) {
      await this.reject(route, comparison.reason ?? 'The outgoing application payload did not match the reviewed form.');
      return 'abort';
    }
    gate.status = 'allowing';
    gate.matchedRequest = request;
    try {
      await route.continue();
    } catch {
      const reason = 'The browser could not confirm whether the matching request was transmitted. Verify directly with the employer.';
      gate.status = 'uncertain';
      gate.result = { status: 'uncertain', reason };
      gate.resolve(gate.result);
      return 'abort';
    }
    this.markMatched(gate);
    return 'continued';
  }

  recordResponse(response: import('playwright').Response): void {
    const gate = this.active;
    if (!gate || !gate.matchedRequest || gate.responseStatus !== null) return;
    if (response.request() === gate.matchedRequest) gate.responseStatus = response.status();
  }

  isMatchedResponse(response: import('playwright').Response): boolean {
    return Boolean(this.active?.matchedRequest && response.request() === this.active.matchedRequest);
  }

  matchedResponseStatus(): number | null {
    return this.active?.responseStatus ?? null;
  }

  private markMatched(gate: ActiveSubmissionPayloadGate): void {
    if (gate.status === 'uncertain') return;
    gate.status = 'matched';
    gate.result = { status: 'matched', reason: null };
    gate.resolve(gate.result);
  }

  async rejectUnpermittedRequest(route: import('playwright').Route): Promise<void> {
    const request = route.request();
    const method = request.method().toUpperCase();
    const active = this.active;
    if (active && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      let targetsEmployerHost = false;
      try {
        const destination = new URL(request.url());
        const submission = new URL(active.snapshot?.action ?? active.resetUrl);
        targetsEmployerHost = destination.hostname.toLowerCase() === submission.hostname.toLowerCase();
      } catch { /* Invalid destinations are blocked without changing the reviewed gate state. */ }
      if (targetsEmployerHost) {
        await this.reject(route, 'A mutating request to an unpermitted employer destination was blocked while submission was armed.');
        return;
      }
    }
    try { await route.abort('blockedbyclient'); }
    catch { /* No submission gate is waiting on this blocked request. */ }
  }

  private async reject(route: import('playwright').Route, reason: string): Promise<void> {
    const gate = this.active;
    if (gate?.status === 'pending') gate.status = 'rejecting';
    let abortSucceeded = true;
    try { await route.abort('blockedbyclient'); }
    catch { abortSucceeded = false; }
    if (!abortSucceeded && gate) {
      gate.status = 'uncertain';
      gate.result = {
        status: 'uncertain',
        reason: 'The browser could not confirm that the outgoing request was blocked. Verify directly with the employer.'
      };
      gate.resolve(gate.result);
    } else if (gate?.status === 'rejecting') {
      gate.status = 'rejected';
      gate.result = { status: 'rejected', reason };
      gate.resolve(gate.result);
    }
  }

  async wait(timeoutMs: number): Promise<BrowserSubmissionPayloadGateResult> {
    const gate = this.active;
    if (!gate) return { status: 'rejected', reason: 'The submission payload gate was not armed.' };
    if (gate.result) return gate.result;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<BrowserSubmissionPayloadGateResult>((resolve) => {
      timeout = setTimeout(() => {
        const result: BrowserSubmissionPayloadGateResult = {
          status: 'rejected',
          reason: 'No matching outgoing application payload was observed. The submission request was not released.'
        };
        if (gate.status === 'pending') {
          gate.status = 'rejected';
          gate.result = result;
          gate.resolve(result);
        } else if (gate.status === 'allowing' || gate.status === 'rejecting') {
          const uncertain: BrowserSubmissionPayloadGateResult = {
            status: 'uncertain',
            reason: 'The browser did not confirm whether the intercepted application request was transmitted or blocked. Verify directly with the employer.'
          };
          gate.status = 'uncertain';
          gate.result = uncertain;
          gate.resolve(uncertain);
        }
        resolve(gate.result ?? result);
      }, Math.max(1000, Math.min(20_000, timeoutMs)));
    });
    try { return await Promise.race([gate.promise, timedOut]); }
    finally { if (timeout) clearTimeout(timeout); }
  }

  resetAfterNavigation(url: string): void {
    if (!this.active || this.active.status !== 'rejected') return;
    try {
      const normalizedUrl = new URL(url);
      normalizedUrl.hash = '';
      if (normalizedUrl.href === this.active.resetUrl) this.active = null;
    } catch { /* Keep the submission gate locked on invalid navigation URLs. */ }
  }
}

function normalizedNetworkMime(value: string | undefined): string {
  const mime = (value ?? '').split(';', 1)[0]?.trim() ?? ''.toLowerCase();
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime) ? mime : '';
}

function boundedNetworkLength(value: string | number | undefined): number | null {
  const length = Number(value ?? 0);
  return Number.isSafeInteger(length) && length > 0 && length <= 100_000_000 ? length : null;
}

export function isPermittedGreenhouseUploadStorageRequest(
  url: URL,
  provider: BrowserProvider,
  uploadDiagnosticsActive: boolean,
  method: string,
  resourceType: string,
  requestMime: string,
  originValue: string
): boolean {
  const host = url.hostname.toLowerCase();
  let origin: URL;
  try { origin = new URL(originValue); } catch { return false; }
  const requestMethod = method.toUpperCase();
  const requestType = resourceType.toLowerCase();
  return provider === 'greenhouse' &&
    uploadDiagnosticsActive &&
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    origin.protocol === 'https:' &&
    !origin.username &&
    !origin.password &&
    !origin.port &&
    isApplicationAdapterHost(origin.hostname, 'greenhouse') &&
    /^grnhse-prod-[a-z0-9-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(host) &&
    ['xhr', 'fetch'].includes(requestType) &&
    (
      requestMethod === 'OPTIONS' ||
      requestMethod === 'PUT' ||
      requestMethod === 'POST' && normalizedNetworkMime(requestMime) === 'multipart/form-data'
    );
}

export function classifyUploadResponseStatus(status: number): string | null {
  if (status === 413) return 'payload_too_large';
  if (status === 415) return 'unsupported_media_type';
  if (status === 401) return 'authentication_required';
  if (status === 403) return 'permission_denied';
  if (status === 422) return 'validation_rejected';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server_error';
  if (status >= 400) return 'http_rejected';
  return null;
}

export function classifyBrowserUploadRoute(url: URL, method: string, resourceType: string, requestMime: string): string | null {
  const path = url.pathname.toLowerCase();
  if (/(?:^|\/)uploads?(?:\/|$)/.test(path)) return 'upload';
  if (/(?:^|\/)attachments?(?:\/|$)/.test(path)) return 'attachment';
  if (/(?:^|\/)(?:resume|resumes|curriculum)(?:\/|$)/.test(path)) return 'resume';
  if (/(?:^|\/)documents?(?:\/|$)/.test(path)) return 'document';
  if (/(?:^|\/)files?(?:\/|$)/.test(path)) return 'file';
  if (method === 'OPTIONS' && ['xhr', 'fetch'].includes(resourceType)) return 'preflight';
  if (method === 'PUT') return 'object_storage';
  if (requestMime === 'multipart/form-data') return 'multipart';
  if (['POST', 'PATCH'].includes(method) && ['xhr', 'fetch'].includes(resourceType)) return 'api_write';
  return null;
}

class DeferredPlaywrightLocator implements BrowserLocator {
  constructor(
    private readonly resolveLocator: () => Promise<Locator>,
    private readonly assertActive: () => void
  ) {}
  private async target(): Promise<PlaywrightLocator> {
    this.assertActive();
    return new PlaywrightLocator(await this.resolveLocator(), this.assertActive);
  }
  async count(): Promise<number> { return (await this.target()).count(); }
  first(): BrowserLocator {
    return new DeferredPlaywrightLocator(async () => (await this.resolveLocator()).first(), this.assertActive);
  }
  nth(index: number): BrowserLocator {
    return new DeferredPlaywrightLocator(async () => (await this.resolveLocator()).nth(index), this.assertActive);
  }
  async evaluate<R>(callback: (element: Element) => R): Promise<R> {
    return (await this.target()).evaluate(callback);
  }
  async evaluateAll<R, A = undefined>(callback: (elements: Element[], argument?: A) => R, argument?: A): Promise<R> {
    return (await this.target()).evaluateAll(callback, argument);
  }
  async click(options?: { timeout?: number }): Promise<void> { await (await this.target()).click(options); }
  async inputValue(options?: { timeout?: number }): Promise<string> { return (await this.target()).inputValue(options); }
  async isVisible(): Promise<boolean> { return (await this.target()).isVisible(); }
  async isEnabled(): Promise<boolean> { return (await this.target()).isEnabled(); }
  async isDisabled(): Promise<boolean> { return (await this.target()).isDisabled(); }
  async fill(value: string, options?: { timeout?: number; expectedCurrentValue?: string }): Promise<void> {
    await (await this.target()).fill(value, options);
  }
  async pressSequentially(value: string, options?: { timeout?: number }): Promise<void> {
    await (await this.target()).pressSequentially(value, options);
  }
  async press(key: string, options?: { timeout?: number }): Promise<void> {
    await (await this.target()).press(key, options);
  }
  async selectOption(value: string | string[], options?: { timeout?: number }): Promise<void> {
    await (await this.target()).selectOption(value, options);
  }
  async setInputFiles(paths: string[]): Promise<void> {
    await (await this.target()).setInputFiles(paths);
  }
}

class PlaywrightPage implements BrowserPage {
  constructor(
    private page: Page,
    private readonly provider: BrowserProvider,
    private readonly expectedHost: string,
    private readonly isPaused: () => boolean,
    private readonly responseStatus: () => number | null,
    private readonly geocodingIssues: () => string[],
    private readonly submissionPayloadGate: PlaywrightSubmissionPayloadGate,
    private readonly uploadDiagnostics: BrowserUploadDiagnosticState,
    private readonly onDialog: (dialog: Dialog) => void
  ) {}
  private inspectionCache: { pageUrl: string; mutationVersion: string; expiresAt: number; value: BrowserPageInspection } | null = null;
  onNavigation(listener: () => void): () => void {
    const handler = (frame: import('playwright').Frame) => {
      if (frame === this.page.mainFrame()) listener();
    };
    this.page.on('framenavigated', handler);
    return () => this.page.off('framenavigated', handler);
  }
  onRelevantResponse(listener: (status: number) => void): () => void {
    const handler = (response: import('playwright').Response) => {
      const request = response.request();
      if (request.isNavigationRequest()) {
        try {
          if (request.frame() === this.page.mainFrame()) listener(response.status());
        } catch { /* Ignore responses detached from a browser frame. */ }
        return;
      }
      if (['xhr', 'fetch'].includes(request.resourceType())) listener(response.status());
    };
    this.page.on('response', handler);
    return () => this.page.off('response', handler);
  }
  private assertActive(): void {
    if (this.isPaused()) throw new Error('Browser assistance is paused for manual attention.');
    if (this.page.isClosed()) throw new Error('The active employer browser page is closed.');
  }
  private async resolveFormLocator(selector: string): Promise<Locator> {
    this.assertActive();
    if (!selector || selector.length > 4000) throw new Error('The employer field selector is invalid.');
    const frames = this.page.frames().filter((frame) =>
      frame !== this.page.mainFrame() &&
      isPermittedApplicationFrameUrl(frame.url(), this.provider, this.expectedHost)
    );
    const candidates = [this.page.mainFrame(), ...frames];
    const isFileInputSelector = /^\s*input\s*\[\s*type\s*=\s*["']?file["']?\s*\]/i.test(selector);
    const matches: Array<{ frame: import('playwright').Frame; locator: Locator }> = [];
    for (const frame of candidates) {
      const locator = frame.locator(selector);
      const visibleCount = await locator.evaluateAll((elements) => elements.filter((element) => {
        const style = getComputedStyle(element);
        return element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
          style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
          !element.closest('[aria-hidden="true"]');
      }).length).catch(() => 0);
      const enabledFileInputCount = isFileInputSelector
        ? await locator.evaluateAll((elements) => elements.filter((element) =>
            element instanceof HTMLInputElement && element.type === 'file' && !element.disabled
          ).length).catch(() => 0)
        : 0;
      if (visibleCount > 0 || enabledFileInputCount > 0) matches.push({ frame, locator });
    }
    if (matches.length > 1) {
      throw new Error('The employer selector matches controls in multiple permitted frames. Maxer left the page unchanged for manual review.');
    }
    return matches[0]?.locator ?? this.page.locator(selector);
  }
  async adoptPopup(popup: Page, record: (type: string) => void): Promise<boolean> {
    const opener = await popup.opener().catch(() => null);
    if (opener !== this.page) {
      await popup.close().catch(() => undefined);
      record('unrelated_popup_blocked');
      return false;
    }
    const isPermitted = () => isPermittedApplicationFrameUrl(popup.url(), this.provider, this.expectedHost);
    if (popup.url() === 'about:blank') {
      await popup.waitForURL((url) => isPermittedApplicationFrameUrl(url.toString(), this.provider, this.expectedHost), {
        timeout: 5000
      }).catch(() => undefined);
    } else {
      await popup.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => undefined);
    }
    if (!isPermitted()) {
      record('off_host_popup_blocked');
      await popup.close().catch(() => undefined);
      return false;
    }
    await installBrowserPageHelpers(popup);
    popup.on('response', (response) => this.submissionPayloadGate.recordResponse(response));
    popup.on('dialog', this.onDialog);
    popup.on('pageerror', () => record('popup_page_error'));
    const previousPage = this.page;
    popup.on('close', () => {
      if (this.page === popup && !previousPage.isClosed()) this.page = previousPage;
      this.inspectionCache = null;
    });
    this.page = popup;
    this.inspectionCache = null;
    record('same_host_popup_adopted');
    return true;
  }
  startUploadDiagnostics(): void {
    this.uploadDiagnostics.events.length = 0;
    this.uploadDiagnostics.requests.clear();
    this.uploadDiagnostics.active = true;
  }
  stopUploadDiagnostics(): BrowserUploadNetworkDiagnostic[] {
    this.uploadDiagnostics.active = false;
    this.uploadDiagnostics.requests.clear();
    return this.uploadDiagnostics.events.slice(-32);
  }
  async url(): Promise<string> { return this.page.url(); }
  async navigate(url: string): Promise<void> {
    this.assertActive();
    this.inspectionCache = null;
    let target: URL;
    try { target = new URL(url); } catch { throw new Error('The employer navigation URL is invalid.'); }
    if (!isPermittedApplicationFrameUrl(target.href, this.provider, this.expectedHost)) {
      throw new Error('The employer navigation destination does not match the selected provider and host.');
    }
    await this.page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  }
  async isClosed(): Promise<boolean> { return this.page.isClosed(); }
  locator(selector: string): BrowserLocator {
    return new DeferredPlaywrightLocator(() => this.resolveFormLocator(selector), () => this.assertActive());
  }
  async getMutationVersion(): Promise<string | null> {
    this.assertActive();
    const frames = this.page.frames().filter((frame) =>
      frame === this.page.mainFrame() ||
      isPermittedApplicationFrameUrl(frame.url(), this.provider, this.expectedHost)
    );
    if (!frames.length || frames.length > 6) return null;
    const versions = await Promise.all(frames.map(async (frame) => {
      try {
        const version = await frame.evaluate(() => window.__maxerBrowserPageHelpers?.getMutationVersion() ?? null);
        return version === null ? null : [frame.url(), version] as [string, string];
      } catch { return null; }
    }));
    if (versions.some((value) => value === null)) return null;
    return JSON.stringify(versions);
  }
  getSubmissionPayloadGateStatus(): BrowserSubmissionPayloadGateStatus {
    return this.submissionPayloadGate.status();
  }
  async captureSubmissionPayload(selector: string, index: number): Promise<CapturedSubmissionPayload | null> {
    this.assertActive();
    if (!this.submissionPayloadGate.status().available) return null;
    const captured = await (await this.resolveFormLocator(selector)).nth(index).evaluate(async (element) => {
      const submitter = element as HTMLButtonElement | HTMLInputElement;
      const form = submitter.form;
      if (!form || !(submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement && submitter.type === 'submit')) return null;
      const target = (submitter.getAttribute('formtarget') ?? form.target).trim().toLowerCase();
      if (target && target !== '_self') return null;
      const action = new URL(submitter.getAttribute('formaction') ? submitter.formAction : form.action);
      action.hash = '';
      const method = (submitter.getAttribute('formmethod') || form.method).toUpperCase();
      const enctypeValue = (submitter.getAttribute('formenctype') || form.enctype).split(';', 1)[0]?.trim() ?? ''.toLowerCase();
      if (method !== 'POST' || (enctypeValue !== 'multipart/form-data' && enctypeValue !== 'application/x-www-form-urlencoded')) return null;
      const enctype: CapturedSubmissionPayload['enctype'] = enctypeValue;
      const entries = Array.from(new FormData(form, submitter).entries());
      if (!entries.length || entries.length > 200) return null;
      if (enctype === 'application/x-www-form-urlencoded' && entries.some(([, value]) => typeof value !== 'string')) return null;
      let totalFileBytes = 0;
      let totalTextBytes = 0;
      for (const [name, value] of entries) {
        if (!name || name.length > 512) return null;
        if (typeof value === 'string') totalTextBytes += new TextEncoder().encode(value).length;
        else totalFileBytes += value.size;
      }
      if (totalFileBytes > 100_000_000 || totalTextBytes > 8_000_000) return null;
      const payloadEntries: CapturedSubmissionPayload['entries'] = [];
      for (const [name, value] of entries) {
        if (typeof value === 'string') {
          payloadEntries.push({ name, kind: 'text', value });
        } else {
          const bytes = await value.arrayBuffer();
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          payloadEntries.push({
            name,
            kind: 'file',
            sha256: Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join(''),
            filename: value.name,
            sizeBytes: value.size,
            contentType: value.type.toLowerCase() || 'application/octet-stream'
          });
        }
      }
      return { action: action.href, method: 'POST' as const, enctype, entries: payloadEntries };
    });
    if (!captured) return null;
    return captured;
  }
  async armSubmissionPayloadGate(snapshot: SubmissionPayloadSnapshot, secretHex: string): Promise<void> {
    this.assertActive();
    await this.submissionPayloadGate.arm(snapshot, secretHex, this.page.url(), this.provider);
  }
  async armSubmissionPayloadCapture(secretHex: string): Promise<void> {
    this.assertActive();
    this.submissionPayloadGate.armCapture(secretHex, this.page.url(), this.provider);
  }
  waitForSubmissionPayloadGate(timeoutMs: number): Promise<BrowserSubmissionPayloadGateResult> {
    return this.submissionPayloadGate.wait(timeoutMs);
  }
  getCapturedSubmissionPayloadSnapshot(): SubmissionPayloadSnapshot | null {
    return this.submissionPayloadGate.capturedSnapshot();
  }
  async waitForSubmissionUiChange(beforeUrl: string, beforeText: string, timeoutMs: number): Promise<void> {
    const timeout = Math.max(1, Math.min(2500, timeoutMs));
    const normalizedBeforeUrl = new URL(beforeUrl);
    normalizedBeforeUrl.hash = '';
    const waits = [
      this.page.waitForFunction(({ url, text }) => {
        const currentUrl = new URL(location.href);
        currentUrl.hash = '';
        const helpers = window.__maxerBrowserPageHelpers;
        return currentUrl.href !== url || (helpers?.textSnapshot(8000) ?? '') !== text ||
          (helpers ? !helpers.hasApplicationForm() : false);
      }, { url: normalizedBeforeUrl.href, text: beforeText }, { polling: 'raf', timeout }).then(() => undefined).catch(() => undefined),
      this.page.waitForURL((url) => {
        const current = new URL(url.toString());
        current.hash = '';
        return current.href !== normalizedBeforeUrl.href;
      }, { timeout }).then(() => undefined).catch(() => undefined)
    ];
    if (this.submissionPayloadGate.matchedResponseStatus() === null) {
      waits.push(this.page.waitForResponse((response) => this.submissionPayloadGate.isMatchedResponse(response), { timeout })
        .then(() => undefined).catch(() => undefined));
    }
    await Promise.race(waits);
  }
  async inspect(): Promise<BrowserPageInspection> {
    const pageUrl = this.page.url();
    let mutationVersion: string | null = null;
    try { mutationVersion = await this.getMutationVersion(); } catch { /* Paused and unsupported drivers are inspected without caching. */ }
    const cached = this.inspectionCache;
    if (!this.isPaused() && mutationVersion && cached && cached.pageUrl === pageUrl &&
        cached.mutationVersion === mutationVersion && cached.expiresAt > Date.now()) {
      return {
        ...cached.value,
        url: pageUrl,
        httpStatus: this.responseStatus(),
        geocodingNetworkIssues: this.geocodingIssues(),
        submissionResponseStatus: this.submissionPayloadGate.matchedResponseStatus()
      };
    }
    const permittedFrames = this.page.frames()
      .filter((frame) => frame === this.page.mainFrame() ||
        isPermittedApplicationFrameUrl(frame.url(), this.provider, this.expectedHost))
      .slice(0, 6);
    const frameData = await Promise.all(permittedFrames.map(async (frame) => {
      try {
        return await frame.evaluate(() => {
          const helpers = window.__maxerBrowserPageHelpers;
          if (!helpers) return null;
          const captchaChallengeVisible = Array.from(document.querySelectorAll('iframe')).some((element) => {
            if (!helpers.isVisible(element, 120, 50)) return false;
            const source = element.getAttribute('src') ?? '';
            const title = element.getAttribute('title') ?? '';
            return /recaptcha\/.*bframe|hcaptcha.*(?:challenge|frame=challenge)|challenges\.cloudflare\.com\/.*turnstile/i.test(source) ||
              /captcha challenge|human verification/i.test(title);
          });
          const otpInputVisible = Array.from(document.querySelectorAll('input')).some((input) => {
            if (!helpers.isVisible(input, 120, 50)) return false;
            const autocomplete = (input.getAttribute('autocomplete') ?? '').toLowerCase();
            if (autocomplete === 'one-time-code') return true;
            const hint = [
              input.getAttribute('aria-label'), input.getAttribute('name'), input.id,
              input.getAttribute('placeholder')
            ].filter(Boolean).join(' ');
            const maxLength = input.maxLength;
            return /one[- ]?time|verification|security|authentication|authenticator|passcode|\botp\b/i.test(hint) &&
              (input.type === 'text' || input.type === 'tel' || input.type === 'number') &&
              maxLength >= 4 && maxLength <= 8;
          });
          return {
            title: document.title.slice(0, 300),
            text: helpers.textSnapshot(8000),
            applicationFormVisible: helpers.hasApplicationForm(),
            verificationSignals: { captchaChallengeVisible, otpInputVisible }
          };
        });
      } catch {
        return null;
      }
    }));
    const inspected = frameData.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    const combinedText = [...new Set(inspected.map((entry) => entry.text).filter(Boolean))].join('\n').slice(0, 8000);
    const mainFrameData = inspected[0];
    const inspection: BrowserPageInspection = {
      url: this.page.url(),
      title: mainFrameData?.title ?? '',
      text: combinedText,
      httpStatus: this.responseStatus(),
      geocodingNetworkIssues: this.geocodingIssues(),
      applicationFormVisible: inspected.some((entry) => entry.applicationFormVisible),
      submissionResponseStatus: this.submissionPayloadGate.matchedResponseStatus(),
      verificationSignals: {
        captchaChallengeVisible: inspected.some((entry) => entry.verificationSignals.captchaChallengeVisible),
        otpInputVisible: inspected.some((entry) => entry.verificationSignals.otpInputVisible)
      }
    };
    let afterMutationVersion: string | null = null;
    try { afterMutationVersion = await this.getMutationVersion(); } catch { /* Do not cache uncertain snapshots. */ }
    if (!this.isPaused() && mutationVersion && afterMutationVersion === mutationVersion && inspection.url === pageUrl) {
      this.inspectionCache = {
        pageUrl,
        mutationVersion,
        expiresAt: Date.now() + 250,
        value: inspection
      };
    } else {
      this.inspectionCache = null;
    }
    return inspection;
  }
  async scrollTo(x: number, y: number): Promise<void> {
    await this.page.evaluate(({ left, top }) => window.scrollTo(left, top), {
      left: Math.max(0, Math.min(200_000, x)),
      top: Math.max(0, Math.min(200_000, y))
    });
  }
  async close(): Promise<void> { await this.page.close(); }
}

class PlaywrightBrowserDriver implements BrowserDriver {
  readonly name = 'playwright' as const;
  private browser: Browser | null = null;
  private activeSessionId: string | null = null;

  async start(sessionId: string, urlValue: string, provider: BrowserProvider, profileAccountId?: string, headless = false, expectedHost?: string, onAttention?: (attention: BrowserDriverAttention) => void, browserChannel: BrowserChannel = 'chromium', browserTorEnabled = false, browserTorPort = 9050): Promise<BrowserDriverSession> {
    const url = validateTarget(urlValue, provider, expectedHost);
    if (browserTorEnabled) {
      try { await probeLocalTorSocks(browserTorPort, url.hostname); }
      catch (error) {
        const reason = error instanceof Error ? error.message : 'The SOCKS5 and Tor DNS checks failed.';
        throw new BrowserDriverStartupError(
          'Maxer could not use the Tor service at 127.0.0.1:' + browserTorPort + '. ' + reason + ' Confirm your local Tor SOCKS5 listener is running and retry. Maxer will not fall back to your direct network connection.',
          'BROWSER_TOR_UNAVAILABLE'
        );
      }
    }
    if (this.browser?.isConnected()) throw new Error('A browser session is already active.');
    let browser: Browser | null = null;
    let browserServer: BrowserServer | null = null;
    let egressProxy: Awaited<ReturnType<typeof createBrowserEgressProxy>> | null = null;
    try {
      egressProxy = await createBrowserEgressProxy({
        ...(browserTorEnabled ? { torPort: browserTorPort } : {}),
        allowHost: (hostname) => {
          if (isPermittedDriverHost(hostname, provider, expectedHost)) return true;
          if (provider !== 'greenhouse') return false;
          return hostname === GREENHOUSE_STATIC_HOST ||
            hostname === GOOGLE_FONTS_STYLESHEET_HOST ||
            hostname === GOOGLE_FONTS_ASSET_HOST ||
            /^grnhse-prod-[a-z0-9-]+\\.s3(?:[.-][a-z0-9-]+)?\\.amazonaws\\.com$/.test(hostname);
        }
      });
      browserServer = await chromium.launchServer({
        host: '127.0.0.1',
        channel: browserChannel,
        headless,
        proxy: {
          server: egressProxy.server,
          username: egressProxy.username,
          password: egressProxy.password
        },
        args: [
          '--proxy-bypass-list=<-loopback>',
          '--disable-quic',
          '--disable-background-networking',
          '--disable-sync',
          '--disable-domain-reliability',
          '--disable-dns-prefetch',
          '--host-resolver-rules=MAP * ~NOTFOUND',
          '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'
        ]
      });
      browser = await chromium.connect(browserServer.wsEndpoint());
      const snapshot = profileAccountId ? loadBrowserProfileSnapshot(profileAccountId, 'playwright') : null;
      let storageState: unknown;
      try { storageState = snapshot ? JSON.parse(snapshot.toString('utf8')) as unknown : undefined; }
      finally { snapshot?.fill(0); }
      const context = await browser.newContext({
        ...(storageState ? { storageState: storageState as never } : {}),
        acceptDownloads: false,
        permissions: [],
        reducedMotion: 'reduce',
        serviceWorkers: 'block'
      });
      const submissionPayloadGate = new PlaywrightSubmissionPayloadGate();
      const uploadDiagnostics: BrowserUploadDiagnosticState = {
        active: false,
        events: [],
        requests: new Map()
      };
      const blockedHostCounts = new Map<string, number>();
      const blockedWebSocketHostCounts = new Map<string, number>();
      const recordUploadDiagnostic = (event: BrowserUploadNetworkDiagnostic) => {
        uploadDiagnostics.events.push(event);
        if (uploadDiagnostics.events.length > 32) uploadDiagnostics.events.shift();
      };
      await context.route('**/*', async (route) => {
        let requestUrl: URL;
        try { requestUrl = new URL(route.request().url()); } catch { await route.abort('blockedbyclient'); return; }
        const request = route.request();
        const method = request.method().toUpperCase();
        const resourceType = request.resourceType();
        const headers = request.headers();
        const requestMime = normalizedNetworkMime(headers['content-type']);
        const greenhouseUploadStorageAllowed = isPermittedGreenhouseUploadStorageRequest(
          requestUrl,
          provider,
          uploadDiagnostics.active,
          method,
          resourceType,
          requestMime,
          headers['origin'] ?? ''
        );
        const allowed = requestUrl.protocol === 'https:' && !requestUrl.username && !requestUrl.password &&
          !requestUrl.port && (isPermittedDriverHost(requestUrl.hostname, provider, expectedHost) ||
            isPermittedBrowserAssetRequest(requestUrl, provider, method, resourceType) || greenhouseUploadStorageAllowed);
        if (!allowed) {
          const blockedHost = incrementBlockedBrowserHostCount(blockedHostCounts, requestUrl.hostname);
          if (blockedHost?.shouldRecord) {
            recordDiagnostic({
              scope: 'browser',
              level: 'warn',
              event: 'browser.network.host_blocked',
              message: 'A browser request was blocked by the employer host policy.',
              details: { provider, host: blockedHost.host, count: blockedHost.count }
            });
          }
          if (provider === 'greenhouse' && uploadDiagnostics.active) {
            const routeClass = classifyBrowserUploadRoute(requestUrl, method, resourceType, requestMime);
            if (routeClass) {
              recordUploadDiagnostic({
                host: requestUrl.hostname.toLowerCase().slice(0, 180),
                routeClass,
                method: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS', 'HEAD'].includes(method) ? method : 'OTHER',
                resourceType: /^[a-z]{1,24}$/i.test(resourceType) ? resourceType : 'other',
                phase: 'failed',
                status: null,
                responseErrorCategory: null,
                failureCode: 'HOST_NOT_ALLOWLISTED',
                requestBytes: boundedNetworkLength(headers['content-length']),
                responseBytes: null,
                requestMime,
                responseMime: ''
              });
            }
          }
          await submissionPayloadGate.rejectUnpermittedRequest(route);
          return;
        }
        const gateResult = await submissionPayloadGate.inspect(route);
        if (gateResult === 'abort' || gateResult === 'continued') return;
        await route.continue();
      });
      await context.routeWebSocket('**/*', (socket) => {
        let host = 'invalid-host';
        try { host = new URL(socket.url()).hostname.toLowerCase(); } catch { /* Do not log malformed socket URLs. */ }
        const blocked = incrementBlockedBrowserHostCount(blockedWebSocketHostCounts, host);
        if (blocked?.shouldRecord) {
          recordDiagnostic({
            scope: 'browser',
            level: 'warn',
            event: 'browser.network.websocket_blocked',
            message: 'An employer-page WebSocket connection was blocked by browser policy.',
            details: { provider, host: blocked.host, count: blocked.count }
          });
        }
        if (!submissionPayloadGate.status().available) submissionPayloadGate.blockWebSocketMessage();
        socket.close({ code: 1008, reason: 'WebSocket access is disabled in the assisted session.' });
      });
      const page = await context.newPage();
      let paused = false;
      const handleDialog = (dialog: Dialog): void => {
        paused = true;
        const attention: BrowserDriverAttention = {
          kind: 'javascript_dialog',
          message: 'The employer page opened a JavaScript dialog. Resolve it directly in the visible browser, then resume Auto Apply.',
          detectedAt: new Date().toISOString()
        };
        recordDiagnostic({
          scope: 'browser',
          level: 'warn',
          event: 'browser.page.dialog_paused',
          message: 'Browser automation paused for a JavaScript dialog that requires user attention.',
          details: { provider, dialogType: dialog.type() }
        });
        onAttention?.(attention);
      };
      page.on('dialog', handleDialog);
      page.on('pageerror', (error) => recordException(error, {
        scope: 'browser',
        event: 'browser.page.uncaught_error',
        details: { provider, driver: 'playwright' }
      }));
      page.on('crash', () => recordDiagnostic({
        scope: 'browser',
        level: 'error',
        event: 'browser.page.crashed',
        message: 'The employer tab renderer crashed.',
        details: { provider, driver: 'playwright' }
      }));
      page.on('console', (message) => {
        if (message.type() !== 'error') return;
        recordDiagnostic({
          scope: 'browser',
          level: 'warn',
          event: 'browser.page.console_error',
          message: 'The employer page emitted a JavaScript console error.',
          details: { provider, driver: 'playwright', consoleType: message.type() }
        });
      });
      page.on('requestfailed', (request) => {
        const resourceType = request.resourceType();
        if (!['document', 'xhr', 'fetch', 'script'].includes(resourceType)) return;
        let host = '';
        try { host = new URL(request.url()).hostname.toLowerCase(); } catch { host = 'invalid-host'; }
        recordDiagnostic({
          scope: 'browser',
          level: 'warn',
          event: 'browser.network.request_failed',
          message: 'An employer-page resource request failed.',
          details: {
            provider,
            host,
            method: request.method().toUpperCase(),
            resourceType,
            failureCode: request.failure()?.errorText?.split(':')[0]?.slice(0, 80) ?? 'unknown'
          }
        });
      });
      page.on('response', (response) => {
        const status = response.status();
        const resourceType = response.request().resourceType();
        if (status < 500 && !(resourceType === 'document' && status >= 400)) return;
        let host = '';
        try { host = new URL(response.url()).hostname.toLowerCase(); } catch { host = 'invalid-host'; }
        recordDiagnostic({
          scope: 'browser',
          level: status >= 500 ? 'error' : 'warn',
          event: status >= 500 ? 'browser.network.server_error' : 'browser.navigation.http_error',
          message: 'An employer-page resource returned an unsuccessful HTTP response.',
          details: { provider, host, status, resourceType, method: response.request().method().toUpperCase() }
        });
      });
      await installBrowserPageHelpers(page);
      let lastHttpStatus: number | null = null;
      const geocodingNetworkIssues: string[] = [];
      const recordGeocodingIssue = (issue: string) => {
        geocodingNetworkIssues.push(issue);
        if (geocodingNetworkIssues.length > 5) geocodingNetworkIssues.shift();
      };
      page.on('request', (request) => {
        if (uploadDiagnostics.active) {
          try {
            const requestUrl = new URL(request.url());
            const method = request.method().toUpperCase();
            const headers = request.headers();
            const requestMime = normalizedNetworkMime(headers['content-type']);
            const resourceType = request.resourceType();
            const routeClass = classifyBrowserUploadRoute(requestUrl, method, resourceType, requestMime);
            if (routeClass) {
              let requestBytes = boundedNetworkLength(headers['content-length']);
              if (requestBytes === null) {
                try {
                  const requestBody = request.postDataBuffer();
                  requestBytes = requestBody ? boundedNetworkLength(requestBody.byteLength) : null;
                } catch { /* Some streamed uploads do not expose a request buffer. */ }
              }
              const snapshot: BrowserUploadRequestSnapshot = {
                host: requestUrl.hostname.toLowerCase().slice(0, 180),
                routeClass,
                method: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS', 'HEAD'].includes(method) ? method : 'OTHER',
                resourceType: /^[a-z]{1,24}$/i.test(resourceType) ? resourceType : 'other',
                requestBytes,
                requestMime
              };
              if (uploadDiagnostics.requests.size >= 32) {
                const oldest = uploadDiagnostics.requests.keys().next();
                if (!oldest.done) uploadDiagnostics.requests.delete(oldest.value);
              }
              uploadDiagnostics.requests.set(request, snapshot);
              recordUploadDiagnostic({
                ...snapshot,
                phase: 'request',
                status: null,
                responseErrorCategory: null,
                failureCode: null,
                responseBytes: null,
                responseMime: ''
              });
            }
          } catch { /* Ignore malformed upload request metadata. */ }
        }
        try {
          if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
            lastHttpStatus = null;
            if (request.method().toUpperCase() === 'GET') submissionPayloadGate.resetAfterNavigation(request.url());
          }
        } catch { /* Ignore detached navigation requests. */ }
      });
      page.on('response', (response) => {
        submissionPayloadGate.recordResponse(response);
        const uploadRequest = uploadDiagnostics.requests.get(response.request());
        if (uploadDiagnostics.active && uploadRequest) {
          try {
            const headers = response.headers();
            recordUploadDiagnostic({
              ...uploadRequest,
              phase: 'response',
              status: response.status(),
              responseErrorCategory: classifyUploadResponseStatus(response.status()),
              failureCode: null,
              responseBytes: boundedNetworkLength(headers['content-length']),
              responseMime: normalizedNetworkMime(headers['content-type'])
            });
          } catch { /* Ignore malformed upload response metadata. */ }
        }
        try {
          const responseUrl = new URL(response.url());
          if (provider === 'greenhouse' && responseUrl.hostname.toLowerCase() === GREENHOUSE_GEOCODING_HOST) {
            const request = response.request();
            const method = ['GET', 'POST', 'OPTIONS', 'HEAD'].includes(request.method().toUpperCase())
              ? request.method().toUpperCase()
              : 'OTHER';
            const headers = response.headers();
            const rawContentType = (headers['content-type'] ?? '').split(';', 1)[0]?.trim() ?? ''.toLowerCase();
            const [mediaType, mediaSubtype] = rawContentType.split('/');
            const contentType = mediaType && mediaSubtype &&
              /^[a-z0-9.+-]+$/.test(mediaType) && /^[a-z0-9.+-]+$/.test(mediaSubtype)
              ? mediaType + '/' + mediaSubtype
              : 'unknown';
            const contentLength = Number(headers['content-length'] ?? 0);
            const lengthLabel = Number.isSafeInteger(contentLength) && contentLength > 0 && contentLength <= 10_000_000
              ? ' bytes=' + contentLength
              : '';
            recordGeocodingIssue(method + ' HTTP ' + response.status() + ' ' + contentType + lengthLabel);
          }
          const request = response.request();
          if (request.isNavigationRequest() && request.frame() === page.mainFrame() &&
              isPermittedDriverHost(responseUrl.hostname, provider, expectedHost)) {
            lastHttpStatus = response.status();
          }
        } catch { /* Ignore malformed response URLs and detached frames. */ }
      });
      page.on('requestfailed', (request) => {
        const uploadRequest = uploadDiagnostics.requests.get(request);
        if (uploadDiagnostics.active && uploadRequest) {
          const rawFailure = request.failure()?.errorText ?? 'NETWORK_FAILURE';
          const failureCode = /^[A-Z0-9_:-]{1,80}$/i.test(rawFailure) ? rawFailure : 'NETWORK_FAILURE';
          recordUploadDiagnostic({
            ...uploadRequest,
            phase: 'failed',
            status: null,
            responseErrorCategory: null,
            failureCode,
            responseBytes: null,
            responseMime: ''
          });
        }
        try {
          const requestUrl = new URL(request.url());
          if (provider === 'greenhouse' && requestUrl.hostname.toLowerCase() === GREENHOUSE_GEOCODING_HOST) {
            const method = ['GET', 'POST', 'OPTIONS', 'HEAD'].includes(request.method().toUpperCase())
              ? request.method().toUpperCase()
              : 'OTHER';
            const failure = request.failure()?.errorText ?? '';
            recordGeocodingIssue(method + ' ' + (/^[A-Z0-9_:-]{1,80}$/i.test(failure) ? failure : 'NETWORK_FAILURE'));
          }
        } catch { /* Ignore malformed request URLs. */ }
      });
      await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 20_000 });
      let checkpointBusy = false;
      const checkpoint = async (): Promise<void> => {
        if (!profileAccountId || checkpointBusy) return;
        checkpointBusy = true;
        try {
          const state = await context.storageState({ indexedDB: true });
          const bytes = Buffer.from(JSON.stringify(state), 'utf8');
          try { saveBrowserProfileSnapshot(profileAccountId, 'playwright', bytes); }
          finally { bytes.fill(0); }
        } catch { /* The previous encrypted checkpoint remains available. */ }
        finally { checkpointBusy = false; }
      };
      const checkpointTimer = setInterval(() => { void checkpoint(); }, 20_000);
      checkpointTimer.unref?.();
      this.browser = browser;
      this.activeSessionId = sessionId;
      let closed = false;
      let closePromise: Promise<void> | null = null;
      const close = (): Promise<void> => {
        if (closePromise) return closePromise;
        closed = true;
        clearInterval(checkpointTimer);
        closePromise = (async () => {
          try {
            await waitForBrowserCleanup(checkpoint(), 5000).catch(() => undefined);
          } finally {
            if (this.activeSessionId === sessionId) {
              this.activeSessionId = null;
              this.browser = null;
            }
            await waitForBrowserCleanup(context.close().catch(() => undefined), 2000);
            try { await browser?.close().catch(() => undefined); }
            finally {
              try {
                if (browserServer) {
                  const result = await closePlaywrightBrowserServer(browserServer);
                  if (result === 'killed') {
                    recordDiagnostic({
                      scope: 'browser',
                      level: 'warn',
                      event: 'browser.process.close_escalated',
                      message: 'The browser did not close gracefully; Maxer terminated its browser process.',
                      details: { provider, channel: browserChannel }
                    });
                  }
                }
              } finally {
                await egressProxy?.close().catch(() => undefined);
                egressProxy = null;
                browserServer = null;
                browser = null;
              }
            }
          }
        })();
        return closePromise;
      };
      const recordCloseFailure = (error: unknown): void => {
        recordException(error, {
          scope: 'browser',
          level: 'error',
          event: 'browser.process.close_failed',
          details: { provider, channel: browserChannel }
        });
      };
      page.on('close', () => { void close().catch(recordCloseFailure); });
      browser.on('disconnected', () => {
        if (!closed) void close().catch(recordCloseFailure);
      });
      const browserPage = new PlaywrightPage(
        page, provider, expectedHost ?? new URL(url.toString()).hostname,
        () => paused, () => lastHttpStatus, () => [...geocodingNetworkIssues],
        submissionPayloadGate, uploadDiagnostics, handleDialog
      );
      page.on('popup', (popup) => {
        void browserPage.adoptPopup(popup, (event) => recordDiagnostic({
          scope: 'browser',
          level: event === 'same_host_popup_adopted' ? 'info' : 'warn',
          event: 'browser.page.popup',
          message: event === 'same_host_popup_adopted'
            ? 'A same-host employer popup was adopted for assisted review.'
            : 'An employer popup was not permitted and was closed.',
          details: { provider, outcome: event }
        })).catch(() => {
          void popup.close().catch(() => undefined);
        });
      });
      return {
        page: browserPage,
        isConnected: async () => !closed && browser?.isConnected() === true && !(await browserPage.isClosed()),
        isPaused: async () => paused,
        pause: async () => { if (closed) throw new Error('The browser session is closed.'); paused = true; },
        resume: async () => { if (closed) throw new Error('The browser session is closed.'); paused = false; },
        close
      };
    } catch (error) {
      try {
        if (browserServer) await closePlaywrightBrowserServer(browserServer);
        else if (browser?.isConnected()) await browser.close().catch(() => undefined);
      } catch (cleanupError) {
        recordException(cleanupError, {
          scope: 'browser',
          level: 'error',
          event: 'browser.process.startup_cleanup_failed',
          details: { provider, channel: browserChannel }
        });
      } finally {
        await egressProxy?.close().catch(() => undefined);
        egressProxy = null;
      }
      const failure = classifyBrowserStartupError(error, browserChannel, headless);
      recordException(error, {
        scope: 'browser',
        level: 'error',
        event: 'browser.playwright.start_failed',
        details: { provider, channel: browserChannel, headless, errorCode: failure.code }
      });
      throw new BrowserDriverStartupError(failure.message, failure.code);
    }
  }
}

class BrowserIpcTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrowserIpcTransportError';
  }
}

interface WorkerResponse<T = unknown> {
  v: number;
  id: string;
  ok: boolean;
  result?: T;
  error?: string;
}

const MAX_IPC_MESSAGE_BYTES = 2 * 1024 * 1024;
const WORKER_READY_TIMEOUT_MS = 6000;
const WORKER_REQUEST_TIMEOUT_MS = 15_000;
const MAX_WORKER_RESTARTS = 3;

class NodriverWorkerSupervisor {
  private readonly events = new BrowserWorkerEventChannel();
  private child: ChildProcess | null = null;
  private privateDirectory = '';
  private socketPath = '';
  private token = '';
  private starting: Promise<void> | null = null;
  private restartCount = 0;
  private restartWindowStartedAt = 0;
  private profileAccountId: string | null = null;


  private signalProcessGroup(child: ChildProcess, signal: NodeJS.Signals): void {
    if (process.platform !== 'win32' && child.pid) {
      try { process.kill(-child.pid, signal); return; } catch { /* Fall back to the direct child. */ }
    }
    if (child.exitCode === null) child.kill(signal);
  }

  private cleanPrivateDirectory(): void {
    const directory = this.privateDirectory;
    this.privateDirectory = '';
    this.socketPath = '';
    this.token = '';
    if (directory) rmSync(directory, { recursive: true, force: true });
  }

  private async startWorker(profileAccountId?: string): Promise<void> {
    if (process.platform === 'win32') {
      throw new Error('The optional nodriver worker currently requires Unix-domain socket support.');
    }
    const script = resolve(process.cwd(), 'python', 'browser_worker.py');
    this.privateDirectory = mkdtempSync(join(getDataDirectory(), 'browser-worker-'));
    try { chmodSync(this.privateDirectory, 0o700); } catch { /* POSIX modes are unavailable on some systems. */ }
    this.socketPath = join(this.privateDirectory, 'worker.sock');
    this.profileAccountId = profileAccountId ?? null;
    if (profileAccountId) {
      try { await restoreNodriverBrowserProfile(profileAccountId, this.privateDirectory); }
      catch (error) { this.cleanPrivateDirectory(); throw error; }
    }
    if (Buffer.byteLength(this.socketPath) >= 100) {
      this.cleanPrivateDirectory();
      throw new Error('The private browser IPC socket path is too long. Move Maxer data to a shorter path.');
    }
    this.token = randomBytes(32).toString('base64url');

    const env: NodeJS.ProcessEnv = {
      MAXER_BROWSER_WORKER_TOKEN: this.token,
      PYTHONUNBUFFERED: '1'
    };
    const allowed = [
      'PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME',
      'XDG_DATA_HOME', 'XDG_STATE_HOME', 'DISPLAY', 'WAYLAND_DISPLAY', 'DBUS_SESSION_BUS_ADDRESS',
      'XAUTHORITY', 'XDG_SESSION_TYPE', 'XDG_CURRENT_DESKTOP', 'TMPDIR'
    ];
    for (const name of allowed) if (process.env[name]) env[name] = process.env[name];

    const executable = process.env.MAXER_PYTHON?.trim() || 'python3';
    const child = spawn(executable, ['-I', '-B', '-u', script, '--socket', this.socketPath, '--parent-pid', String(process.pid)], {
      cwd: process.cwd(),
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
      detached: true
    });
    this.child = child;
    let diagnosticBuffer = '';
    child.stderr?.on('data', (chunk: Buffer | string) => {
      diagnosticBuffer = (diagnosticBuffer + String(chunk)).slice(-32768);
      let newline = diagnosticBuffer.indexOf('\n');
      while (newline >= 0) {
        const line = diagnosticBuffer.slice(0, newline).trim();
        diagnosticBuffer = diagnosticBuffer.slice(newline + 1);
        if (line.startsWith('MAXER_EVENT ')) {
          try {
            if (!this.events.dispatch(JSON.parse(line.slice('MAXER_EVENT '.length)))) {
              recordDiagnostic({ scope: 'browser-worker', level: 'warn', event: 'browser.worker.event_rejected' });
            }
          } catch {
            recordDiagnostic({ scope: 'browser-worker', level: 'warn', event: 'browser.worker.event_parse_failed' });
          }
        } else if (line.startsWith('MAXER_DIAGNOSTIC ')) {
          try {
            const payload = JSON.parse(line.slice('MAXER_DIAGNOSTIC '.length)) as {
              event?: unknown; exceptionType?: unknown; traceback?: unknown;
            };
            recordException({
              name: typeof payload.exceptionType === 'string' ? payload.exceptionType : 'Error',
              message: 'Python browser worker exception',
              stack: typeof payload.traceback === 'string' ? payload.traceback : null
            }, {
              scope: 'browser-worker',
              level: 'error',
              event: typeof payload.event === 'string' ? payload.event : 'browser.worker.exception',
              details: { runtime: 'python-nodriver' }
            });
          } catch {
            recordDiagnostic({ scope: 'browser-worker', level: 'warn', event: 'browser.worker.diagnostic_parse_failed' });
          }
        }
        newline = diagnosticBuffer.indexOf('\n');
      }
    });
    let spawnFailure: Error | null = null;
    child.once('exit', (code, signal) => {
      if ((code !== null && code !== 0) || (signal && !['SIGTERM', 'SIGINT'].includes(signal))) {
        recordDiagnostic({
          scope: 'browser-worker',
          level: 'error',
          event: 'browser.worker.process_exit',
          message: 'The Python browser worker exited unexpectedly.',
          details: { exitCode: code, signal: signal ?? 'none' }
        });
      }
      this.signalProcessGroup(child, 'SIGTERM');
      if (this.child === child) this.child = null;
      if (!this.child) this.cleanPrivateDirectory();
    });
    child.once('error', (error) => {
      spawnFailure = error;
      recordException(error, {
        scope: 'browser-worker',
        event: 'browser.worker.process_spawn_failed',
        level: 'error',
        details: { runtime: 'python-nodriver' }
      });
      this.signalProcessGroup(child, 'SIGTERM');
      if (this.child === child) this.child = null;
      this.cleanPrivateDirectory();
    });

    const startedAt = Date.now();
    while (Date.now() - startedAt < WORKER_READY_TIMEOUT_MS) {
      if (spawnFailure || child.exitCode !== null) {
        this.cleanPrivateDirectory();
        throw new Error('The nodriver worker could not be spawned. Check MAXER_PYTHON and its installed requirements.');
      }
      try {
        await this.callSocket('health', {}, 750);
        return;
      } catch {
        await delay(100);
      }
    }
    this.signalProcessGroup(child, 'SIGTERM');
    this.cleanPrivateDirectory();
    throw new Error('The nodriver worker did not open its private IPC socket.');
  }

  private async ensureReady(profileAccountId?: string): Promise<void> {
    if (this.child && this.child.exitCode === null) return;
    if (this.starting) return this.starting;

    const now = Date.now();
    if (now - this.restartWindowStartedAt > 60_000) {
      this.restartWindowStartedAt = now;
      this.restartCount = 0;
    }
    if (this.restartCount >= MAX_WORKER_RESTARTS) {
      throw new Error('The nodriver worker exceeded its restart limit. Restart Maxer to try again.');
    }
    this.starting = (async () => {
      let lastError: unknown;
      for (let attempt = 0; attempt < MAX_WORKER_RESTARTS; attempt += 1) {
        this.restartCount += 1;
        try {
          await this.startWorker(profileAccountId);
          return;
        } catch (error) {
          lastError = error;
          await delay(200 * (2 ** attempt));
        }
      }
      throw lastError instanceof Error ? lastError : new Error('The nodriver worker could not be started.');
    })();
    try { await this.starting; } finally { this.starting = null; }
  }

  private callSocket<T>(op: string, payload: Record<string, unknown>, timeoutMs: number): Promise<T> {
    return new Promise((resolvePromise, rejectPromise) => {
      if (!this.socketPath || !this.token) {
        rejectPromise(new Error('The nodriver worker is not ready.'));
        return;
      }
      const socket: Socket = createConnection({ path: this.socketPath });
      const request = {
        ...payload,
        v: 1,
        id: randomUUID(),
        token: this.token,
        op
      };
      const body = Buffer.from(JSON.stringify(request) + '\n', 'utf8');
      if (body.byteLength > MAX_IPC_MESSAGE_BYTES) {
        socket.destroy();
        rejectPromise(new BrowserIpcTransportError('The browser IPC request is too large.'));
        return;
      }
      let responseText = '';
      let settled = false;
      const finish = (error?: Error, value?: T): void => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (error) rejectPromise(error);
        else resolvePromise(value as T);
      };
      socket.setTimeout(timeoutMs, () => finish(new BrowserIpcTransportError('The browser IPC request timed out.')));
      socket.once('error', () => finish(new BrowserIpcTransportError('The private browser IPC connection failed.')));
      socket.on('data', (chunk) => {
        responseText += chunk.toString('utf8');
        if (Buffer.byteLength(responseText) > MAX_IPC_MESSAGE_BYTES) {
          finish(new BrowserIpcTransportError('The browser IPC response is too large.'));
          return;
        }
        const newline = responseText.indexOf('\n');
        if (newline < 0) return;
        if (responseText.indexOf('\n', newline + 1) !== -1) {
          finish(new BrowserIpcTransportError('The browser IPC response is malformed.'));
          return;
        }
        try {
          const response = JSON.parse(responseText.slice(0, newline)) as WorkerResponse<T>;
          if (response.v !== 1 || response.id !== request.id) throw new BrowserIpcTransportError('Mismatched browser IPC response.');
          if (!response.ok) throw new Error(response.error || 'The browser worker rejected the request.');
          finish(undefined, response.result as T);
        } catch (error) {
          finish(error instanceof Error ? error : new BrowserIpcTransportError('Invalid browser IPC response.'));
        }
      });
      socket.once('connect', () => socket.write(body));
    });
  }

  subscribeEvents(sessionId: string, handlers: BrowserWorkerEventHandlers): () => void {
    return this.events.subscribe(sessionId, handlers);
  }

  async request<T>(op: string, payload: Record<string, unknown> = {}, timeoutMs = WORKER_REQUEST_TIMEOUT_MS, profileAccountId?: string): Promise<T> {
    await this.ensureReady(profileAccountId);
    try {
      return await this.callSocket<T>(op, payload, timeoutMs);
    } catch (error) {
      if (error instanceof BrowserIpcTransportError) this.terminateWorker();
      throw error;
    }
  }

  async checkpointProfile(accountId: string): Promise<void> {
    if (this.profileAccountId !== accountId || !this.privateDirectory) return;
    await saveNodriverBrowserProfile(accountId, this.privateDirectory, false);
  }

  async persistProfile(accountId: string): Promise<void> {
    if (this.profileAccountId !== accountId || !this.privateDirectory) return;
    await saveNodriverBrowserProfile(accountId, this.privateDirectory);
    this.terminateWorker();
  }

  shutdown(): void {
    this.terminateWorker();
  }

  private terminateWorker(): void {
    const child = this.child;
    this.child = null;
    if (child && child.exitCode === null) this.signalProcessGroup(child, 'SIGTERM');
    this.cleanPrivateDirectory();
  }
}

const supervisor = new NodriverWorkerSupervisor();
process.once('exit', () => supervisor.shutdown());

class NodriverLocator implements BrowserLocator {
  constructor(
    private readonly sessionId: string,
    private readonly selector: string,
    private readonly index: number | null = null
  ) {}

  async count(): Promise<number> {
    const result = await supervisor.request<{ count: number }>('count', {
      sessionId: this.sessionId, selector: this.selector
    });
    return result.count;
  }
  first(): BrowserLocator { return new NodriverLocator(this.sessionId, this.selector, 0); }
  nth(index: number): BrowserLocator {
    if (!Number.isInteger(index) || index < 0 || index > 1000) {
      throw new Error('Invalid browser element index.');
    }
    return new NodriverLocator(this.sessionId, this.selector, index);
  }
  async evaluate<R>(callback: (element: Element) => R): Promise<R> {
    const result = await supervisor.request<{ value: R }>('evaluate', {
      sessionId: this.sessionId,
      selector: this.selector,
      index: this.index ?? 0,
      expression: callback.toString(),
      mode: 'one'
    });
    return result.value;
  }
  async evaluateAll<R, A = undefined>(callback: (elements: Element[], argument?: A) => R, argument?: A): Promise<R> {
    let serializedArgument = 'null';
    try { serializedArgument = JSON.stringify(argument ?? null); }
    catch { throw new Error('The browser evaluation argument is not serializable.'); }
    if (Buffer.byteLength(serializedArgument, 'utf8') > 8192) {
      throw new Error('The browser evaluation argument exceeds the size limit.');
    }
    const result = await supervisor.request<{ value: R }>('evaluate', {
      sessionId: this.sessionId,
      selector: this.selector,
      expression: callback.toString(),
      argument: JSON.parse(serializedArgument) as unknown,
      mode: 'all'
    });
    return result.value;
  }
  async click(options?: { timeout?: number }): Promise<void> {
    const result = await supervisor.request<{ clicked: boolean }>('click', {
      sessionId: this.sessionId, selector: this.selector, index: this.index ?? 0
    }, options?.timeout ?? WORKER_REQUEST_TIMEOUT_MS);
    if (!result.clicked) throw new Error('The browser could not click the selected control.');
  }
  inputValue(): Promise<string> {
    return this.evaluate((element) => {
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
          element instanceof HTMLSelectElement) return element.value;
      const control = element as HTMLElement;
      const role = control.getAttribute('role') ?? '';
      if (control.isContentEditable || ['textbox', 'searchbox', 'spinbutton'].includes(role)) {
        return control.getAttribute('aria-valuetext') || control.getAttribute('aria-valuenow') ||
          (control.innerText || control.textContent || '');
      }
      return '';
    });
  }
  async isVisible(): Promise<boolean> {
    try { return await this.evaluate((element) => element.getClientRects().length > 0); } catch { return false; }
  }
  async isEnabled(): Promise<boolean> {
    try { return await this.evaluate((element) => !('disabled' in element) || !(element as HTMLInputElement).disabled); }
    catch { return false; }
  }
  async isDisabled(): Promise<boolean> {
    try { return await this.evaluate((element) => 'disabled' in element && Boolean((element as HTMLInputElement).disabled)); }
    catch { return true; }
  }
  async fill(value: string, options?: { timeout?: number; expectedCurrentValue?: string }): Promise<void> {
    if (!value || Buffer.byteLength(value, 'utf8') > 8192) throw new Error('Invalid browser text input.');
    const state = await this.evaluate((element) => {
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        return { kind: 'native', value: element.value };
      }
      const control = element as HTMLElement;
      const role = control.getAttribute('role') ?? '';
      if (control.isContentEditable || ['textbox', 'searchbox', 'spinbutton'].includes(role)) {
        return {
          kind: 'keyboard',
          value: control.getAttribute('aria-valuetext') || control.getAttribute('aria-valuenow') ||
            (control.innerText || control.textContent || '')
        };
      }
      return { kind: 'unsupported', value: '' };
    });
    if (options?.expectedCurrentValue !== undefined &&
        state.value.trim() !== options.expectedCurrentValue.trim()) {
      throw new Error('Browser field changed before the confirmed replacement.');
    }
    if (options?.expectedCurrentValue === undefined && state.value.trim()) {
      throw new Error('Refusing to overwrite a populated browser field.');
    }
    if (state.kind === 'native') {
      await supervisor.request('fill', {
        sessionId: this.sessionId,
        selector: this.selector,
        index: this.index ?? 0,
        value,
        ...(options?.expectedCurrentValue !== undefined ? { expectedCurrentValue: options.expectedCurrentValue } : {})
      });
      return;
    }
    if (state.kind !== 'keyboard') throw new Error('The custom employer control does not support verified text entry.');
    await this.click(options?.timeout === undefined ? {} : { timeout: options.timeout });
    await this.press('Control+A', options?.timeout === undefined ? {} : { timeout: options.timeout });
    const result = await supervisor.request<{ typed: boolean }>('type_text', {
      sessionId: this.sessionId,
      selector: this.selector,
      index: this.index ?? 0,
      value,
      ...(options?.expectedCurrentValue !== undefined ? { expectedCurrentValue: options.expectedCurrentValue } : {})
    }, options?.timeout ?? WORKER_REQUEST_TIMEOUT_MS);
    if (!result.typed) throw new Error('The browser did not accept text input for the custom employer control.');
  }
  async pressSequentially(value: string, options?: { timeout?: number }): Promise<void> {
    if (!value || Buffer.byteLength(value, 'utf8') > 8192) throw new Error('Invalid browser text input.');
    if ((await this.inputValue()).trim()) throw new Error('Refusing to overwrite a populated browser field.');
    const result = await supervisor.request<{ typed: boolean }>('type_text', {
      sessionId: this.sessionId, selector: this.selector, index: this.index ?? 0, value
    }, options?.timeout ?? WORKER_REQUEST_TIMEOUT_MS);
    if (!result.typed) throw new Error('The browser did not accept the requested text.');
  }
  async press(key: string, options?: { timeout?: number }): Promise<void> {
    const result = await supervisor.request<{ pressed: boolean }>('press', {
      sessionId: this.sessionId, selector: this.selector, index: this.index ?? 0, key
    }, options?.timeout ?? WORKER_REQUEST_TIMEOUT_MS);
    if (!result.pressed) throw new Error('The browser did not accept keyboard input.');
  }
  async selectOption(value: string | string[]): Promise<void> {
    const values = Array.isArray(value) ? value : [value];
    if (!values.length || values.length > 20 || values.some((item) => typeof item !== 'string' || Buffer.byteLength(item, 'utf8') > 1024)) {
      throw new Error('Choose between one and twenty valid browser options.');
    }
    if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 8192) throw new Error('The browser option value is too large.');
    await supervisor.request('select_option', {
      sessionId: this.sessionId, selector: this.selector, index: this.index ?? 0, value
    });
  }
  async setInputFiles(paths: string[]): Promise<void> {
    if (!paths.length || paths.length > 10 || paths.some((path) => typeof path !== 'string' || path.length > 4096)) {
      throw new Error('Choose between one and ten valid document files.');
    }
    await supervisor.request('set_files', {
      sessionId: this.sessionId, selector: this.selector, index: this.index ?? 0, files: paths
    }, 15000);
  }
}

class NodriverPage implements BrowserPage {
  constructor(private readonly sessionId: string) {}
  async url(): Promise<string> {
    const result = await supervisor.request<{ active: boolean; url: string }>('status', { sessionId: this.sessionId });
    if (!result.active) throw new Error('The browser session is closed.');
    return result.url;
  }
  onNavigation(listener: () => void): () => void {
    return supervisor.subscribeEvents(this.sessionId, { onNavigation: listener });
  }
  onRelevantResponse(listener: (status: number) => void): () => void {
    return supervisor.subscribeEvents(this.sessionId, { onRelevantResponse: listener });
  }
  startUploadDiagnostics(): void {}
  stopUploadDiagnostics(): BrowserUploadNetworkDiagnostic[] { return []; }
  async navigate(url: string): Promise<void> {
    await supervisor.request('navigate', { sessionId: this.sessionId, url }, 30_000);
  }
  async inspect(): Promise<BrowserPageInspection> {
    return supervisor.request<BrowserPageInspection>('inspect', { sessionId: this.sessionId }, 5000);
  }
  async waitForSubmissionUiChange(_beforeUrl: string, _beforeText: string, timeoutMs: number): Promise<void> {
    await delay(Math.max(0, Math.min(1000, timeoutMs)));
  }
  async getMutationVersion(): Promise<string | null> { return null; }
  getSubmissionPayloadGateStatus(): BrowserSubmissionPayloadGateStatus {
    return {
      supported: false,
      available: false,
      reason: 'The Nodriver worker does not yet expose outgoing request-body interception. Automatic submission is disabled; submit manually in the employer browser.'
    };
  }
  async captureSubmissionPayload(): Promise<null> { return null; }
  async armSubmissionPayloadGate(): Promise<void> {
    throw new Error('Automatic submission is disabled because Nodriver cannot inspect outgoing request bodies.');
  }
  async armSubmissionPayloadCapture(): Promise<void> {
    throw new Error('API payload capture is disabled because Nodriver cannot inspect outgoing request bodies.');
  }
  getCapturedSubmissionPayloadSnapshot(): SubmissionPayloadSnapshot | null { return null; }
  async waitForSubmissionPayloadGate(): Promise<BrowserSubmissionPayloadGateResult> {
    return { status: 'rejected', reason: 'Nodriver does not support the submission payload gate.' };
  }
  async isClosed(): Promise<boolean> {
    try {
      const result = await supervisor.request<{ active: boolean }>('status', { sessionId: this.sessionId }, 2000);
      return !result.active;
    } catch { return true; }
  }
  locator(selector: string): BrowserLocator {
    if (!selector || selector.length > 512) throw new Error('Invalid browser selector.');
    return new NodriverLocator(this.sessionId, selector);
  }
  async scrollTo(x: number, y: number): Promise<void> {
    await supervisor.request('scroll', {
      sessionId: this.sessionId,
      x: Math.max(0, Math.min(200_000, x)),
      y: Math.max(0, Math.min(200_000, y))
    });
  }
  async close(): Promise<void> {
    await supervisor.request('stop', { sessionId: this.sessionId }, 10_000);
  }
}

class NodriverBrowserDriver implements BrowserDriver {
  readonly name = 'nodriver' as const;
  private activeSessionId: string | null = null;

  async start(sessionId: string, urlValue: string, provider: BrowserProvider, profileAccountId?: string, headless = false, expectedHost?: string, onAttention?: (attention: BrowserDriverAttention) => void, browserChannel: BrowserChannel = 'chromium', browserTorEnabled = false): Promise<BrowserDriverSession> {
    if (browserTorEnabled) {
      throw new BrowserDriverStartupError(
        'Tor routing currently requires the Playwright browser driver. Set MAXER_BROWSER_DRIVER=playwright and restart Maxer to use the local Tor service.',
        'BROWSER_TOR_UNSUPPORTED_DRIVER'
      );
    }
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Nodriver is experimental and is not available in production. Use the Playwright driver.');
    }
    const url = validateTarget(urlValue, provider, expectedHost);
    if (provider === 'custom' && !(await isPublicHostname(url.hostname))) throw new Error('The employer host does not resolve exclusively to public network addresses.');
    if (this.activeSessionId) {
      const previous = this.activeSessionId;
      const status = await supervisor.request<{ active: boolean }>('status', { sessionId: previous }, 2000)
        .catch(() => ({ active: false }));
      if (status.active) throw new Error('A nodriver browser session is already active.');
      this.activeSessionId = null;
    }
    try {
      await supervisor.request('start', { sessionId, url: url.toString(), provider, expectedHost: expectedHost ?? null, headless }, 30_000, profileAccountId);
    } catch (error) {
      supervisor.shutdown();
      throw error;
    }
    this.activeSessionId = sessionId;
    let closed = false;
    let checkpointBusy = false;
    const checkpoint = async (): Promise<void> => {
      if (!profileAccountId || checkpointBusy || closed) return;
      checkpointBusy = true;
      try { await supervisor.checkpointProfile(profileAccountId); } catch { /* Retain the last valid encrypted checkpoint. */ }
      finally { checkpointBusy = false; }
    };
    const checkpointTimer = setInterval(() => { void checkpoint(); }, 20_000);
    checkpointTimer.unref?.();
    const close = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      clearInterval(checkpointTimer);
      try {
        await supervisor.request('stop', { sessionId }, 10_000);
        if (profileAccountId) await supervisor.persistProfile(profileAccountId);
      } finally {
        supervisor.shutdown();
        if (this.activeSessionId === sessionId) this.activeSessionId = null;
      }
    };
    return {
      page: new NodriverPage(sessionId),
      isConnected: async () => {
        if (closed) return false;
        try {
          const result = await supervisor.request<{ active: boolean }>('status', { sessionId }, 2000, profileAccountId);
          if (!result.active) {
            closed = true;
            clearInterval(checkpointTimer);
            if (this.activeSessionId === sessionId) this.activeSessionId = null;
          }
          return result.active;
        } catch {
          closed = true;
          clearInterval(checkpointTimer);
          if (this.activeSessionId === sessionId) this.activeSessionId = null;
          return false;
        }
      },
      isPaused: async () => {
        if (closed) return false;
        const result = await supervisor.request<{ paused: boolean }>('status', { sessionId }, 2000);
        return result.paused;
      },
      pause: async () => { await supervisor.request('pause', { sessionId }, 3000); },
      resume: async () => { await supervisor.request('resume', { sessionId }, 3000); },
      close
    };
  }
}

let selectedDriver: BrowserDriver | null = null;

export function getBrowserDriver(): BrowserDriver {
  const name = getBrowserDriverName();
  if (!selectedDriver || selectedDriver.name !== name) {
    selectedDriver = name === 'nodriver' ? new NodriverBrowserDriver() : new PlaywrightBrowserDriver();
  }
  return selectedDriver;
}
