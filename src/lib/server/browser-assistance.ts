import { randomUUID } from 'node:crypto';
import { chromium, type Browser } from 'playwright';
import { getDatabase } from './db/index.js';

export type BrowserProvider = 'greenhouse' | 'lever';

export interface BrowserAssistanceSession {
  id: string;
  applicationId: string;
  provider: BrowserProvider;
  employerName: string;
  title: string;
  host: string;
  startedAt: string;
}

interface BrowserTarget extends BrowserAssistanceSession {
  url: string;
}

interface ActiveBrowserSession {
  details: BrowserAssistanceSession;
  browser: Browser;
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

let activeSession: ActiveBrowserSession | null = null;
let startingSession: Promise<BrowserAssistanceSession> | null = null;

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
    "COALESCE(NULLIF(r.apply_url, ''), NULLIF(r.source_url, ''), NULLIF(j.manual_url, '')) AS applicationUrl, " +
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
    sourceKind: string | null;
  } | undefined;

  if (!row) return null;
  const resolved = resolveSupportedApplicationUrl(row.applicationUrl, row.sourceKind);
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
} {
  const target = getBrowserTarget(applicationId);
  const session = activeSession?.details.applicationId === applicationId ? activeSession.details : null;
  return { supported: target !== null, session };
}

export async function startApplicationBrowserAssistance(applicationId: string): Promise<BrowserAssistanceSession> {
  const target = getBrowserTarget(applicationId);
  if (!target) {
    throw new BrowserAssistanceError('Browser assistance currently supports verified Greenhouse and Lever application pages only.', 422);
  }

  if (activeSession) {
    if (activeSession.details.applicationId === applicationId) return activeSession.details;
    throw new BrowserAssistanceError('Another assisted browser session is already open. Stop it before opening another application.', 409);
  }

  if (startingSession) {
    throw new BrowserAssistanceError('A browser session is already starting. Try again after it opens.', 409);
  }

  const launch = (async (): Promise<BrowserAssistanceSession> => {
    let browser: Browser | null = null;
    const details: BrowserAssistanceSession = {
      id: randomUUID(),
      applicationId: target.applicationId,
      provider: target.provider,
      employerName: target.employerName,
      title: target.title,
      host: target.host,
      startedAt: new Date().toISOString()
    };

    try {
      browser = await chromium.launch({ headless: false });
      const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block' });
      await context.route('**/*', async (route) => {
        if (isPermittedBrowserRequestUrl(route.request().url(), target.provider)) {
          await route.continue();
        } else {
          await route.abort('blockedbyclient');
        }
      });

      await context.routeWebSocket('**/*', async (socket) => {
        await socket.close({ code: 1008, reason: 'WebSocket access is disabled in the initial assisted session.' });
      });

      const page = await context.newPage();
      activeSession = { details, browser };
      browser.on('disconnected', () => {
        if (activeSession?.details.id === details.id) activeSession = null;
      });
      page.on('close', () => {
        if (activeSession?.details.id === details.id) {
          activeSession = null;
          void browser?.close().catch(() => undefined);
        }
      });

      await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
      return details;
    } catch {
      if (activeSession?.details.id === details.id) activeSession = null;
      if (browser?.isConnected()) await browser.close().catch(() => undefined);
      throw new BrowserAssistanceError(
        'A visible browser could not be started or the application page could not be opened. Install Chromium with `npx playwright install chromium` and run Maxer on a graphical desktop.',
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

export async function stopApplicationBrowserAssistance(applicationId: string): Promise<boolean> {
  if (!activeSession || activeSession.details.applicationId !== applicationId) return false;
  const current = activeSession;
  activeSession = null;
  await current.browser.close();
  return true;
}

export function getApplicationBrowserAssistanceSession(applicationId: string): BrowserAssistanceSession | null {
  return activeSession?.details.applicationId === applicationId ? activeSession.details : null;
}
