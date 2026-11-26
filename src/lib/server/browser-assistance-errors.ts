export type BrowserAssistanceErrorCode = 'BROWSER_ASSISTANCE_FAILED' | 'VAULT_REAUTH_REQUIRED' | 'VAULT_LOCKED' | 'UPLOAD_CONTROLS_MISSING' | 'AUTO_APPLY_CANCELLED' | 'BROWSER_NOT_INSTALLED' | 'BROWSER_DISPLAY_UNAVAILABLE' | 'BROWSER_SYSTEM_DEPENDENCY_MISSING' | 'BROWSER_NETWORK_FILTER_FAILED' | 'BROWSER_TOR_UNAVAILABLE' | 'BROWSER_TOR_UNSUPPORTED_DRIVER' | 'BROWSER_START_FAILED' | 'BROWSER_SHUTDOWN_FAILED';

export class BrowserAssistanceError extends Error {
  constructor(message: string, readonly status: number, readonly code: BrowserAssistanceErrorCode = 'BROWSER_ASSISTANCE_FAILED') {
    super(message);
    this.name = 'BrowserAssistanceError';
  }
}

export class BrowserSubmissionPayloadRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrowserSubmissionPayloadRejectedError';
  }
}
