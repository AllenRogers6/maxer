export type BrowserAssistanceErrorCode = 'BROWSER_ASSISTANCE_FAILED' | 'VAULT_REAUTH_REQUIRED' | 'VAULT_LOCKED' | 'UPLOAD_CONTROLS_MISSING' | 'AUTO_APPLY_CANCELLED';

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
