import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Browser, type Locator, type Page } from 'playwright';
import { getDataDirectory } from './db/index.js';
import { loadBrowserProfileSnapshot, restoreNodriverBrowserProfile, saveBrowserProfileSnapshot, saveNodriverBrowserProfile } from './browser-profiles.js';

export type BrowserDriverName = 'playwright' | 'nodriver';
export type BrowserProvider = 'greenhouse' | 'lever';

export interface BrowserLocator {
  count(): Promise<number>;
  first(): BrowserLocator;
  nth(index: number): BrowserLocator;
  evaluate<R>(callback: (element: Element) => R): Promise<R>;
  evaluateAll<R>(callback: (elements: Element[]) => R): Promise<R>;
  inputValue(options?: { timeout?: number }): Promise<string>;
  isVisible(): Promise<boolean>;
  isEnabled(): Promise<boolean>;
  isDisabled(): Promise<boolean>;
  fill(value: string, options?: { timeout?: number }): Promise<void>;
}

export interface BrowserUploadFile {
  name: string;
  contentType: string;
  bytes: Buffer;
}

export interface BrowserPage {
  url(): Promise<string>;
  isClosed(): Promise<boolean>;
  locator(selector: string): BrowserLocator;
  setInputFiles(selector: string, files: BrowserUploadFile[], index?: number): Promise<void>;
  clickSubmit(): Promise<void>;
  close(): Promise<void>;
}

export interface BrowserDriverSession {
  page: BrowserPage;
  isConnected(): Promise<boolean>;
  close(): Promise<void>;
}

export interface BrowserDriver {
  readonly name: BrowserDriverName;
  start(sessionId: string, url: string, provider: BrowserProvider, profileAccountId?: string): Promise<BrowserDriverSession>;
}

const PROVIDER_HOSTS: Record<BrowserProvider, Set<string>> = {
  greenhouse: new Set(['boards.greenhouse.io', 'job-boards.greenhouse.io']),
  lever: new Set(['jobs.lever.co'])
};
const AUXILIARY_HOSTS = new Set([
  'www.google.com', 'www.gstatic.com', 'www.recaptcha.net', 'recaptcha.net',
  'www.hcaptcha.com', 'hcaptcha.com'
]);

export function getBrowserDriverName(): BrowserDriverName {
  const value = (process.env.MAXER_BROWSER_DRIVER ?? 'playwright').trim().toLowerCase();
  if (value !== 'playwright' && value !== 'nodriver') {
    throw new Error('MAXER_BROWSER_DRIVER must be playwright or nodriver.');
  }
  return value;
}

function validateTarget(urlValue: string, provider: BrowserProvider): URL {
  const url = new URL(urlValue);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !PROVIDER_HOSTS[provider].has(url.hostname.toLowerCase())) {
    throw new Error('The browser destination is not permitted.');
  }
  return url;
}

class PlaywrightLocator implements BrowserLocator {
  constructor(private readonly locator: Locator) {}
  count(): Promise<number> { return this.locator.count(); }
  first(): BrowserLocator { return new PlaywrightLocator(this.locator.first()); }
  nth(index: number): BrowserLocator { return new PlaywrightLocator(this.locator.nth(index)); }
  evaluate<R>(callback: (element: Element) => R): Promise<R> {
    return this.locator.evaluate(callback as never) as Promise<R>;
  }
  evaluateAll<R>(callback: (elements: Element[]) => R): Promise<R> {
    return this.locator.evaluateAll(callback as never) as Promise<R>;
  }
  inputValue(options?: { timeout?: number }): Promise<string> { return this.locator.inputValue(options); }
  isVisible(): Promise<boolean> { return this.locator.isVisible(); }
  isEnabled(): Promise<boolean> { return this.locator.isEnabled(); }
  isDisabled(): Promise<boolean> { return this.locator.isDisabled(); }
  async fill(value: string, options?: { timeout?: number }): Promise<void> {
    if ((await this.locator.inputValue(options)).trim()) {
      throw new Error('Refusing to overwrite a populated browser field.');
    }
    await this.locator.fill(value, options);
  }
}

class PlaywrightPage implements BrowserPage {
  constructor(private readonly page: Page) {}
  async url(): Promise<string> { return this.page.url(); }
  async isClosed(): Promise<boolean> { return this.page.isClosed(); }
  locator(selector: string): BrowserLocator { return new PlaywrightLocator(this.page.locator(selector)); }
  async setInputFiles(selector: string, files: BrowserUploadFile[], index = 0): Promise<void> {
    if (!files.length || files.length > 5 || !Number.isInteger(index) || index < 0 || index > 20) throw new Error('Invalid attachment selection.');
    const target = this.page.locator(selector).nth(index);
    if (await target.count() !== 1 || !(await target.isVisible()) || !(await target.isEnabled())) throw new Error('The selected attachment field is unavailable.');
    const isFileInput = await target.evaluate((element) => element instanceof HTMLInputElement && element.type === 'file');
    if (!isFileInput) throw new Error('The selected control is not a file input.');
    await target.setInputFiles(files.map((file) => ({ name: file.name, mimeType: file.contentType, buffer: file.bytes })));
  }
  async clickSubmit(): Promise<void> {
    const submit = this.page.locator('button[type="submit"]:visible, input[type="submit"]:visible');
    if (await submit.count() !== 1 || !(await submit.isEnabled())) throw new Error('Automatic submission requires exactly one enabled submit control.');
    await submit.click({ timeout: 5000 });
  }
  async close(): Promise<void> { await this.page.close(); }
}

class PlaywrightBrowserDriver implements BrowserDriver {
  readonly name = 'playwright' as const;
  private browser: Browser | null = null;
  private activeSessionId: string | null = null;

  async start(sessionId: string, urlValue: string, provider: BrowserProvider, profileAccountId?: string): Promise<BrowserDriverSession> {
    const url = validateTarget(urlValue, provider);
    if (this.browser?.isConnected()) throw new Error('A browser session is already active.');
    let browser: Browser | null = null;
    try {
      browser = await chromium.launch({ headless: false });
      const snapshot = profileAccountId ? loadBrowserProfileSnapshot(profileAccountId, 'playwright') : null;
      let storageState: unknown;
      try { storageState = snapshot ? JSON.parse(snapshot.toString('utf8')) as unknown : undefined; }
      finally { snapshot?.fill(0); }
      const context = await browser.newContext({
        ...(storageState ? { storageState: storageState as never } : {}),
        acceptDownloads: false,
        serviceWorkers: 'block'
      });
      await context.route('**/*', async (route) => {
        let requestUrl: URL;
        try { requestUrl = new URL(route.request().url()); } catch { await route.abort('blockedbyclient'); return; }
        const allowed = requestUrl.protocol === 'https:' && !requestUrl.username && !requestUrl.password &&
          !requestUrl.port &&
          (PROVIDER_HOSTS[provider].has(requestUrl.hostname.toLowerCase()) ||
            AUXILIARY_HOSTS.has(requestUrl.hostname.toLowerCase()));
        if (allowed) await route.continue();
        else await route.abort('blockedbyclient');
      });
      await context.routeWebSocket('**/*', async (socket) => {
        await socket.close({ code: 1008, reason: 'WebSocket access is disabled in the assisted session.' });
      });
      const page = await context.newPage();
      await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 20_000 });
      this.browser = browser;
      this.activeSessionId = sessionId;
      let closed = false;
      const close = async (): Promise<void> => {
        if (closed) return;
        closed = true;
        if (this.activeSessionId === sessionId) {
          this.activeSessionId = null;
          this.browser = null;
        }
        if (profileAccountId) {
          try {
            const state = await context.storageState({ indexedDB: true });
            const bytes = Buffer.from(JSON.stringify(state), 'utf8');
            try { saveBrowserProfileSnapshot(profileAccountId, 'playwright', bytes); }
            finally { bytes.fill(0); }
          } catch { /* Browser shutdown remains mandatory if profile persistence fails. */ }
        }
        if (browser?.isConnected()) await browser.close().catch(() => undefined);
      };
      page.on('close', () => { void close(); });
      browser.on('disconnected', () => {
        if (this.activeSessionId === sessionId) {
          this.activeSessionId = null;
          this.browser = null;
        }
      });
      return {
        page: new PlaywrightPage(page),
        isConnected: async () => !closed && browser?.isConnected() === true && !page.isClosed(),
        close
      };
    } catch {
      if (browser?.isConnected()) await browser.close().catch(() => undefined);
      throw new Error('A visible Playwright browser could not be started. Install Chromium and use a graphical desktop.');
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
  private child: ChildProcess | null = null;
  private privateDirectory = '';
  private socketPath = '';
  private token = '';
  private starting: Promise<void> | null = null;
  private restartCount = 0;
  private restartWindowStartedAt = 0;
  private profileAccountId: string | null = null;

  stageAttachment(file: BrowserUploadFile): string {
    const filename = file.name.toLowerCase();
    const extension = filename.endsWith('.pdf') ? '.pdf' : filename.endsWith('.docx') ? '.docx' : '';
    if (!this.privateDirectory || !extension || !Buffer.isBuffer(file.bytes) || file.bytes.length < 1 || file.bytes.length > 10 * 1024 * 1024) {
      throw new Error('Only PDF and DOCX attachments up to 10 MiB are supported.');
    }
    if ((extension === '.pdf' && !file.bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) ||
        (extension === '.docx' && !(file.bytes[0] === 0x50 && file.bytes[1] === 0x4b && file.bytes[2] === 0x03 && file.bytes[3] === 0x04))) {
      throw new Error('Attachment content does not match its file type.');
    }
    const directory = join(this.privateDirectory, 'attachments');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    try { chmodSync(directory, 0o700); } catch { /* POSIX modes are unavailable on some systems. */ }
    const path = join(directory, randomUUID() + extension);
    writeFileSync(path, file.bytes, { flag: 'wx', mode: 0o600 });
    return path;
  }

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
      stdio: 'ignore',
      windowsHide: true,
      detached: true
    });
    this.child = child;
    let spawnFailure: Error | null = null;
    child.once('exit', () => {
      this.signalProcessGroup(child, 'SIGTERM');
      if (this.child === child) this.child = null;
      if (!this.child) this.cleanPrivateDirectory();
    });
    child.once('error', (error) => {
      spawnFailure = error;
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

  async request<T>(op: string, payload: Record<string, unknown> = {}, timeoutMs = WORKER_REQUEST_TIMEOUT_MS, profileAccountId?: string): Promise<T> {
    await this.ensureReady(profileAccountId);
    try {
      return await this.callSocket<T>(op, payload, timeoutMs);
    } catch (error) {
      if (error instanceof BrowserIpcTransportError) this.terminateWorker();
      throw error;
    }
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
  async evaluateAll<R>(callback: (elements: Element[]) => R): Promise<R> {
    const result = await supervisor.request<{ value: R }>('evaluate', {
      sessionId: this.sessionId,
      selector: this.selector,
      expression: callback.toString(),
      mode: 'all'
    });
    return result.value;
  }
  inputValue(): Promise<string> {
    return this.evaluate((element) => (element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value);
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
  async fill(value: string): Promise<void> {
    if (Buffer.byteLength(value, 'utf8') > 8192) throw new Error('The browser field value is too large.');
    await supervisor.request('fill', {
      sessionId: this.sessionId, selector: this.selector, index: this.index ?? 0, value
    });
  }
}

class NodriverPage implements BrowserPage {
  constructor(private readonly sessionId: string) {}
  async url(): Promise<string> {
    const result = await supervisor.request<{ active: boolean; url: string }>('status', { sessionId: this.sessionId });
    if (!result.active) throw new Error('The browser session is closed.');
    return result.url;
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
  async setInputFiles(selector: string, files: BrowserUploadFile[], index = 0): Promise<void> {
    if (!selector || selector.length > 512 || !files.length || files.length > 5 || !Number.isInteger(index) || index < 0 || index > 20) throw new Error('Invalid attachment selection.');
    const paths = files.map((file) => supervisor.stageAttachment(file));
    await supervisor.request('upload', { sessionId: this.sessionId, selector, index, files: paths });
  }
  async clickSubmit(): Promise<void> {
    await supervisor.request('submit', { sessionId: this.sessionId }, 10_000);
  }
  async close(): Promise<void> {
    await supervisor.request('stop', { sessionId: this.sessionId }, 10_000);
  }
}

class NodriverBrowserDriver implements BrowserDriver {
  readonly name = 'nodriver' as const;
  private activeSessionId: string | null = null;

  async start(sessionId: string, urlValue: string, provider: BrowserProvider, profileAccountId?: string): Promise<BrowserDriverSession> {
    const url = validateTarget(urlValue, provider);
    if (this.activeSessionId) {
      const previous = this.activeSessionId;
      const status = await supervisor.request<{ active: boolean }>('status', { sessionId: previous }, 2000)
        .catch(() => ({ active: false }));
      if (status.active) throw new Error('A nodriver browser session is already active.');
      this.activeSessionId = null;
    }
    try {
      await supervisor.request('start', { sessionId, url: url.toString(), provider }, 30_000, profileAccountId);
    } catch (error) {
      supervisor.shutdown();
      throw error;
    }
    this.activeSessionId = sessionId;
    let closed = false;
    const close = async (): Promise<void> => {
      if (closed) return;
      closed = true;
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
          const result = await supervisor.request<{ active: boolean }>('status', { sessionId }, 2000);
          if (!result.active && this.activeSessionId === sessionId) this.activeSessionId = null;
          return result.active;
        } catch {
          if (this.activeSessionId === sessionId) this.activeSessionId = null;
          return false;
        }
      },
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
