import type { Page, Request, Response } from 'playwright';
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

function normalizedFailureCode(value: string): string {
  return /^[A-Z0-9_:-]{1,80}$/i.test(value) ? value : 'NETWORK_FAILURE';
}

export function normalizedNetworkMime(value: string | undefined): string {
  const mime = (value ?? '').split(';', 1)[0]?.trim() ?? ''.toLowerCase();
  return mime.length <= 120 && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime) ? mime : '';
}

export function boundedNetworkLength(value: string | number | undefined): number | null {
  const length = Number(value ?? 0);
  return Number.isSafeInteger(length) && length > 0 && length <= 100_000_000 ? length : null;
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

export class BrowserUploadDiagnosticCollector {
  private active = false;
  private readonly events: BrowserUploadNetworkDiagnostic[] = [];
  private readonly requests = new Map<Request, BrowserUploadRequestSnapshot>();

  get isActive(): boolean {
    return this.active;
  }

  start(): void {
    this.events.length = 0;
    this.requests.clear();
    this.active = true;
  }

  stop(): BrowserUploadNetworkDiagnostic[] {
    this.active = false;
    this.requests.clear();
    return this.events.slice(-32);
  }

  record(event: BrowserUploadNetworkDiagnostic): void {
    this.events.push(event);
    if (this.events.length > 32) this.events.shift();
  }

  observeRequest(request: Request): void {
    if (!this.active) return;
    try {
      const requestUrl = new URL(request.url());
      const method = request.method().toUpperCase();
      const headers = request.headers();
      const requestMime = normalizedNetworkMime(headers['content-type']);
      const resourceType = request.resourceType();
      const routeClass = classifyBrowserUploadRoute(requestUrl, method, resourceType, requestMime);
      if (!routeClass) return;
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
      if (this.requests.size >= 32) {
        const oldest = this.requests.keys().next();
        if (!oldest.done) this.requests.delete(oldest.value);
      }
      this.requests.set(request, snapshot);
      this.record({
        ...snapshot,
        phase: 'request',
        status: null,
        responseErrorCategory: null,
        failureCode: null,
        responseBytes: null,
        responseMime: ''
      });
    } catch { /* Ignore malformed upload request metadata. */ }
  }

  observeResponse(response: Response): void {
    if (!this.active) return;
    const request = response.request();
    const snapshot = this.requests.get(request);
    if (!snapshot) return;
    this.requests.delete(request);
    try {
      const headers = response.headers();
      this.record({
        ...snapshot,
        phase: 'response',
        status: response.status(),
        responseErrorCategory: classifyUploadResponseStatus(response.status()),
        failureCode: null,
        responseBytes: boundedNetworkLength(headers['content-length']),
        responseMime: normalizedNetworkMime(headers['content-type'])
      });
    } catch { /* Ignore malformed upload response metadata. */ }
  }

  observeFailure(request: Request): void {
    if (!this.active) return;
    const snapshot = this.requests.get(request);
    if (!snapshot) return;
    this.requests.delete(request);
    const failureCode = normalizedFailureCode(request.failure()?.errorText ?? 'NETWORK_FAILURE');
    this.record({
      ...snapshot,
      phase: 'failed',
      status: null,
      responseErrorCategory: null,
      failureCode,
      responseBytes: null,
      responseMime: ''
    });
  }
}

export function attachBrowserUploadDiagnosticListeners(page: Page, collector: BrowserUploadDiagnosticCollector): void {
  page.on('request', (request) => collector.observeRequest(request));
  page.on('response', (response) => collector.observeResponse(response));
  page.on('requestfailed', (request) => collector.observeFailure(request));
}
