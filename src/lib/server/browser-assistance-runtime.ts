import type { BrowserProvider, BrowserPage, BrowserDriverSession } from './browser-driver.js';
import type { BrowserFinalApplicationReview } from './browser-assistance-review.js';
import type { SubmissionPayloadSnapshot } from './application-submission-payload.js';

export interface BrowserSubmissionSession {
  details: { applicationId: string; provider: BrowserProvider; host: string };
  page: BrowserPage;
  driverSession: Pick<BrowserDriverSession, 'isConnected'>;
  submissionPayloadKey: string;
  submissionPayloadSnapshot: SubmissionPayloadSnapshot | null;
}

export interface BrowserSubmissionRuntime {
  getSession(applicationId: string): BrowserSubmissionSession | null;
  requireApplicationCapability(applicationId: string, capability: 'submit'): { host: string; platformId: string };
  requireRunningBrowserSession(session: BrowserSubmissionSession): Promise<void>;
  getBrowserFinalApplicationReview(applicationId: string): Promise<BrowserFinalApplicationReview>;
  isBrowserDebugEnabled(): boolean;
  recordBrowserDebug(
    enabled: boolean,
    scope: 'browser' | 'auto-apply',
    event: string,
    details?: Record<string, string | number | boolean | null>,
    level?: 'info' | 'warn' | 'error'
  ): void;
}
