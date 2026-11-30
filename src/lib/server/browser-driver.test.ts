import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createSubmissionPayloadSnapshot, isLikelyFinalApplicationApiPath, type CapturedSubmissionPayload } from './application-submission-payload.js';
import { PlaywrightSubmissionPayloadGate, classifyBrowserUploadRoute, classifyUploadResponseStatus, isPermittedGreenhouseUploadStorageRequest, isPermittedDriverHost, isPermittedApplicationFrameUrl, isSameOriginSubmissionFrame, incrementBlockedBrowserHostCount, isPermittedBrowserAssetRequest, getBrowserDriver, getBrowserDriverName, closePlaywrightBrowserServer, classifyBrowserStartupError } from './browser-driver.js';

const originalDriver = process.env.MAXER_BROWSER_DRIVER;

afterEach(() => {
  if (originalDriver === undefined) delete process.env.MAXER_BROWSER_DRIVER;
  else process.env.MAXER_BROWSER_DRIVER = originalDriver;
});


function createPayloadGateFixture() {
  const secretHex = Buffer.alloc(32, 11).toString('hex');
  const pageUrl = 'https://jobs.example.test/apply-form';
  const captured: CapturedSubmissionPayload = {
    action: 'https://jobs.example.test/submit',
    method: 'POST',
    enctype: 'application/x-www-form-urlencoded',
    entries: [
      { name: 'first_name', kind: 'text', value: 'Ada' },
      { name: 'csrf_token', kind: 'text', value: 'single-use-token' }
    ]
  };
  const snapshot = createSubmissionPayloadSnapshot(captured, secretHex)!;
  const body = Buffer.from(new URLSearchParams([
    ['first_name', 'Ada'],
    ['csrf_token', 'single-use-token']
  ]).toString());
  return { secretHex, pageUrl, snapshot, body };
}

function createInterceptedRequest(body: Buffer, options: {
  abortFails?: boolean;
  method?: string;
  navigation?: boolean;
  childFrame?: boolean;
  frameUrl?: string;
  continuePromise?: Promise<void>;
  resourceType?: string;
  url?: string;
  contentType?: string;
} = {}) {
  const state = { continued: false, aborted: false };
  const request = {
    url: () => options.url ?? 'https://jobs.example.test/submit',
    method: () => options.method ?? 'POST',
    headers: () => ({ 'content-type': options.contentType ?? 'application/x-www-form-urlencoded' }),
    postDataBuffer: () => body,
    isNavigationRequest: () => options.navigation ?? true,
    resourceType: () => options.resourceType ?? ((options.navigation ?? true) ? 'document' : 'image'),
    frame: () => ({ parentFrame: () => options.childFrame ? {} : null, url: () => options.frameUrl ?? 'https://jobs.example.test/apply-form' })
  };
  const route = {
    request: () => request,
    continue: async () => { await options.continuePromise; state.continued = true; },
    abort: async () => {
      if (options.abortFails) throw new Error('interception could not abort');
      state.aborted = true;
    }
  };
  return { route, request, state };
}

describe('scoped Greenhouse application assets', () => {
  it('allows only static GET resources from exact Greenhouse and Google Fonts hosts', () => {
    const allowed = (url: string, method: string, type: string) =>
      isPermittedBrowserAssetRequest(new URL(url), 'greenhouse', method, type);
    expect(allowed('https://job-boards.cdn.greenhouse.io/assets/application.js', 'GET', 'script')).toBe(true);
    expect(allowed('https://job-boards.cdn.greenhouse.io/assets/application.css', 'GET', 'stylesheet')).toBe(true);
    expect(allowed('https://job-boards.cdn.greenhouse.io/assets/route-loader.js', 'GET', 'fetch')).toBe(true);
    expect(allowed('https://job-boards.cdn.greenhouse.io/assets/entry.client-DC94RlXZ.js', 'GET', 'fetch')).toBe(true);
    expect(allowed('https://job-boards.cdn.greenhouse.io/api/application-fields', 'GET', 'fetch')).toBe(false);
    expect(allowed('https://job-boards.cdn.greenhouse.io/assets/route-loader.js?email=private', 'GET', 'fetch')).toBe(false);
    expect(allowed('https://job-boards.cdn.greenhouse.io/assets/route-loader.js', 'POST', 'fetch')).toBe(false);
    expect(allowed('https://fonts.googleapis.com/css?family=Inter', 'GET', 'stylesheet')).toBe(true);
    expect(allowed('https://fonts.gstatic.com/s/inter.woff2', 'GET', 'font')).toBe(true);
    expect(allowed('https://evil.example/application.js', 'GET', 'script')).toBe(false);
    expect(allowed('https://job-boards.cdn.greenhouse.io/upload', 'POST', 'xhr')).toBe(false);
    expect(allowed('https://fonts.googleapis.com/css?family=Inter', 'GET', 'script')).toBe(false);
    expect(allowed('https://job-boards.cdn.greenhouse.io/assets/application.js', 'GET', 'document')).toBe(false);
    expect(isPermittedBrowserAssetRequest(new URL('http://job-boards.cdn.greenhouse.io/application.js'), 'greenhouse', 'GET', 'script')).toBe(false);
    expect(isPermittedBrowserAssetRequest(new URL('https://job-boards.cdn.greenhouse.io/application.js'), 'lever', 'GET', 'script')).toBe(false);
  });
});

describe('scoped Greenhouse upload storage access', () => {
  it('allows only active Greenhouse multipart uploads from a Greenhouse origin', () => {
    const storageUrl = new URL('https://grnhse-prod-jben-us-east-1.s3.amazonaws.com/');
    const origin = 'https://job-boards.greenhouse.io';
    expect(isPermittedGreenhouseUploadStorageRequest(
      storageUrl, 'greenhouse', true, 'POST', 'xhr', 'multipart/form-data', origin
    )).toBe(true);
    expect(isPermittedGreenhouseUploadStorageRequest(
      storageUrl, 'greenhouse', true, 'OPTIONS', 'xhr', '', origin
    )).toBe(true);
    expect(isPermittedGreenhouseUploadStorageRequest(
      storageUrl, 'greenhouse', true, 'PUT', 'fetch', 'application/pdf', origin
    )).toBe(true);
  });

  it('blocks unrelated origins, buckets, inactive, insecure, and non-upload requests', () => {
    const storageUrl = new URL('https://grnhse-prod-jben-us-east-1.s3.amazonaws.com/');
    const origin = 'https://job-boards.greenhouse.io';
    const allowed = (url: URL, provider = 'greenhouse', active = true, method = 'POST', resourceType = 'xhr', mime = 'multipart/form-data', requestOrigin = origin) =>
      isPermittedGreenhouseUploadStorageRequest(url, provider as 'greenhouse', active, method, resourceType, mime, requestOrigin);
    expect(allowed(storageUrl, 'greenhouse', false)).toBe(false);
    expect(allowed(storageUrl, 'lever')).toBe(false);
    expect(allowed(storageUrl, 'greenhouse', true, 'POST', 'xhr', 'multipart/form-data', 'https://evil.example')).toBe(false);
    expect(allowed(storageUrl, 'greenhouse', true, 'POST', 'xhr', 'multipart/form-data', '')).toBe(false);
    expect(allowed(new URL('https://other-bucket.s3.amazonaws.com/'))).toBe(false);
    expect(allowed(new URL('http://grnhse-prod-jben-us-east-1.s3.amazonaws.com/'))).toBe(false);
    expect(allowed(new URL('https://grnhse-prod-jben-us-east-1.s3.amazonaws.com:8443/'))).toBe(false);
    expect(allowed(storageUrl, 'greenhouse', true, 'POST', 'document')).toBe(false);
    expect(allowed(storageUrl, 'greenhouse', true, 'POST', 'xhr', 'application/json')).toBe(false);
  });
});

describe('employer upload network diagnostics', () => {
  it('classifies Greenhouse upload and storage requests without preserving URL paths or query strings', () => {
    expect(classifyBrowserUploadRoute(
      new URL('https://boards-api.greenhouse.io/v1/boards/acme/jobs/123/attachments?signature=private'),
      'POST',
      'xhr',
      'application/json'
    )).toBe('attachment');
    expect(classifyBrowserUploadRoute(
      new URL('https://storage.example.test/object/opaque-id?signature=private'),
      'PUT',
      'fetch',
      'application/pdf'
    )).toBe('object_storage');
    expect(classifyBrowserUploadRoute(
      new URL('https://boards-api.greenhouse.io/api/v1/upload'),
      'POST',
      'fetch',
      'multipart/form-data'
    )).toBe('upload');
  });

  it('captures preflight requests for employer upload APIs', () => {
    expect(classifyBrowserUploadRoute(
      new URL('https://boards-api.greenhouse.io/api/v1/applications/123'),
      'OPTIONS',
      'fetch',
      ''
    )).toBe('preflight');
  });

  it('maps employer upload HTTP failures to actionable categories', () => {
    expect(classifyUploadResponseStatus(413)).toBe('payload_too_large');
    expect(classifyUploadResponseStatus(415)).toBe('unsupported_media_type');
    expect(classifyUploadResponseStatus(401)).toBe('authentication_required');
    expect(classifyUploadResponseStatus(403)).toBe('permission_denied');
    expect(classifyUploadResponseStatus(422)).toBe('validation_rejected');
    expect(classifyUploadResponseStatus(429)).toBe('rate_limited');
    expect(classifyUploadResponseStatus(503)).toBe('server_error');
    expect(classifyUploadResponseStatus(201)).toBeNull();
  });

  it('does not misclassify profile routes as file uploads', () => {
    expect(classifyBrowserUploadRoute(
      new URL('https://boards-api.greenhouse.io/api/v1/profile'),
      'POST',
      'fetch',
      'application/json'
    )).toBe('api_write');
  });

  it('keeps diagnostic network events to metadata rather than request bodies or full URLs', () => {
    const diagnostics = readFileSync(new URL('./browser-upload-diagnostics.ts', import.meta.url), 'utf8');
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    expect(diagnostics).toContain('requestMime');
    expect(diagnostics).toContain('responseMime');
    expect(diagnostics).toContain('failureCode');
    expect(diagnostics).toContain('request.postDataBuffer()');
    expect(diagnostics).toContain('requestBody.byteLength');
    expect(diagnostics).toContain('this.requests.clear()');
    expect(diagnostics).not.toContain('requestBody.toString');
    expect(diagnostics).not.toContain('postData:');
    expect(diagnostics).not.toContain('url: requestUrl');
    expect(diagnostics).not.toContain('requestUrl.href');
    expect(driver).toContain('attachBrowserUploadDiagnosticListeners(page, uploadDiagnostics)');
  });
});

describe('mutation-aware browser form scan cache', () => {
  it('caches visible control scans and field metadata until relevant DOM mutations occur', () => {
    const helper = readFileSync(new URL('./browser-page-helpers.ts', import.meta.url), 'utf8');
    expect(helper).toContain('new MutationObserver');
    expect(helper).toContain('observer.takeRecords()');
    expect(helper).toContain('cachedControlScan');
    expect(helper).toContain('new WeakMap<Element');
    expect(helper).toContain('currentMutationVersion');
    expect(helper).toContain("['data-maxer-question-uid', 'data-maxer-reviewed-uid']");
    expect(helper).toContain("getMutationVersion: () => documentToken + ':' + currentMutationVersion()");
    expect(helper).toContain('scanControls');
  });
});

describe('serialized browser page helper compatibility', () => {
  it('installs an identity __name shim before defining serialized arrow helpers', () => {
    const source = readFileSync(new URL('./browser-page-helpers.ts', import.meta.url), 'utf8');
    expect(source).toContain("typeof window.__name !== 'function'");
    expect(source).toContain("Object.defineProperty(window, '__name'");
  });
});

describe('Playwright submission payload gate', () => {
  it('blocks generic, profile, upload, GraphQL, and telemetry requests during API capture', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.armCapture(fixture.secretHex, fixture.pageUrl);
    const request = createInterceptedRequest(Buffer.from(JSON.stringify({ candidate: 'x' })), {
      url: 'https://jobs.example.test/graphql',
      method: 'POST',
      contentType: 'application/json',
      navigation: false,
      resourceType: 'fetch',
      frameUrl: fixture.pageUrl
    });
    expect(await gate.inspect(request.route as never)).toBe('abort');
    expect(request.state.aborted).toBe(true);
    expect(gate.capturedSnapshot()).toBeNull();
    expect((await gate.wait(1000)).status).toBe('rejected');
  });

  it('captures and blocks a single same-origin React/API JSON request before transmission', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.armCapture(fixture.secretHex, fixture.pageUrl);
    const json = JSON.stringify({ candidate: { email: 'private@example.test' }, answers: [{ id: 'q1', value: 'Yes' }] });
    const route = createInterceptedRequest(Buffer.from(json), {
      url: 'https://jobs.example.test/api/application/submit',
      method: 'POST',
      contentType: 'application/json',
      navigation: false,
      resourceType: 'fetch',
      frameUrl: fixture.pageUrl
    });
    expect(await gate.inspect(route.route as never)).toBe('abort');
    expect(route.state.aborted).toBe(true);
    expect(route.state.continued).toBe(false);
    expect((await gate.wait(1000)).status).toBe('captured');
    expect(gate.capturedSnapshot()?.enctype).toBe('application/json');
    expect(JSON.stringify(gate.capturedSnapshot())).not.toContain('private@example.test');
  });

  it('invalidates a captured API payload when a second employer write occurs', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.armCapture(fixture.secretHex, fixture.pageUrl);
    const first = createInterceptedRequest(Buffer.from(JSON.stringify({ application: { answer: 'Yes' } })), {
      url: 'https://jobs.example.test/api/application/submit',
      method: 'POST',
      contentType: 'application/json',
      navigation: false,
      resourceType: 'fetch',
      frameUrl: fixture.pageUrl
    });
    expect(await gate.inspect(first.route as never)).toBe('abort');
    expect(gate.capturedSnapshot()).not.toBeNull();
    const second = createInterceptedRequest(Buffer.from(JSON.stringify({ tracking: true })), {
      url: 'https://jobs.example.test/api/application/track',
      method: 'POST',
      contentType: 'application/json',
      navigation: false,
      resourceType: 'fetch',
      frameUrl: fixture.pageUrl
    });
    expect(await gate.inspect(second.route as never)).toBe('abort');
    expect(gate.capturedSnapshot()).toBeNull();
    expect((await gate.wait(1000)).status).toBe('rejected');
  });

  it('releases only the exact reviewed request and blocks a second mutation', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    expect(gate.status().available).toBe(true);
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);
    expect(gate.status().available).toBe(false);

    const first = createInterceptedRequest(fixture.body);
    expect(await gate.inspect(first.route as never)).toBe('continued');
    expect(first.state.continued).toBe(true);
    expect(first.state.aborted).toBe(false);
    expect(await gate.wait(1000)).toEqual({ status: 'matched', reason: null });

    const duplicate = createInterceptedRequest(fixture.body);
    expect(await gate.inspect(duplicate.route as never)).toBe('abort');
    expect(duplicate.state.aborted).toBe(true);
    expect(gate.status().available).toBe(false);
    expect(await gate.wait(1000)).toMatchObject({
      status: 'uncertain',
      reason: expect.stringContaining('additional employer write')
    });
  });

  it('passes safe resource requests and auxiliary verification posts while submission is armed', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);

    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const request = createInterceptedRequest(fixture.body, { method });
      expect(await gate.inspect(request.route as never)).toBe('pass');
      expect(request.state.aborted).toBe(false);
    }
    const captcha = createInterceptedRequest(fixture.body, {
      method: 'POST',
      navigation: false,
      resourceType: 'xhr',
      url: 'https://www.google.com/recaptcha/api2/anchor'
    });
    expect(await gate.inspect(captcha.route as never)).toBe('pass');
    expect(captcha.state.continued).toBe(false);
    expect(captcha.state.aborted).toBe(false);
  });

  it('blocks unrelated auxiliary-host mutations without rejecting the reviewed employer submission', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);

    const unrelatedPost = createInterceptedRequest(fixture.body, {
      method: 'POST',
      url: 'https://www.google.com/analytics/events'
    });
    expect(await gate.inspect(unrelatedPost.route as never)).toBe('abort');
    expect(unrelatedPost.state.aborted).toBe(true);

    const unrelatedPut = createInterceptedRequest(fixture.body, {
      method: 'PUT',
      url: 'https://www.google.com/recaptcha/api2/anchor'
    });
    expect(await gate.inspect(unrelatedPut.route as never)).toBe('abort');
    expect(unrelatedPut.state.aborted).toBe(true);

    const reviewed = createInterceptedRequest(fixture.body);
    expect(await gate.inspect(reviewed.route as never)).toBe('continued');
    expect(reviewed.state.continued).toBe(true);
  });

  it('still blocks employer requests that do not match the reviewed submission', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);

    const changedEndpoint = createInterceptedRequest(fixture.body, {
      url: 'https://jobs.example.test/another-submit'
    });
    expect(await gate.inspect(changedEndpoint.route as never)).toBe('abort');
    expect(changedEndpoint.state.aborted).toBe(true);
    expect((await gate.wait(1000)).status).toBe('rejected');
  });

  it('continues to block non-POST mutations on employer hosts', async () => {
    const fixture = createPayloadGateFixture();
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const gate = new PlaywrightSubmissionPayloadGate();
      gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);
      const request = createInterceptedRequest(fixture.body, { method });
      expect(await gate.inspect(request.route as never)).toBe('abort');
      expect(request.state.aborted).toBe(true);
      expect((await gate.wait(1000)).status).toBe('rejected');
    }
  });

  it('releases exact main-frame fetch and XHR submissions once', async () => {
    const fixture = createPayloadGateFixture();
    for (const resourceType of ['fetch', 'xhr']) {
      const gate = new PlaywrightSubmissionPayloadGate();
      gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);
      const request = createInterceptedRequest(fixture.body, {
        navigation: false,
        resourceType
      });

      expect(await gate.inspect(request.route as never)).toBe('continued');
      expect(request.state.continued).toBe(true);
      expect(await gate.wait(1000)).toEqual({ status: 'matched', reason: null });

      const duplicate = createInterceptedRequest(fixture.body, {
        navigation: false,
        resourceType
      });
      expect(await gate.inspect(duplicate.route as never)).toBe('abort');
      expect(duplicate.state.aborted).toBe(true);
    }
  });

  it('allows the exact reviewed payload from a same-origin employer frame', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);
    const request = createInterceptedRequest(fixture.body, {
      navigation: false,
      resourceType: 'fetch',
      childFrame: true,
      frameUrl: 'https://jobs.example.test/apply-form'
    });
    expect(await gate.inspect(request.route as never)).toBe('continued');
    expect(request.state.continued).toBe(true);
    expect(await gate.wait(1000)).toMatchObject({ status: 'matched' });
  });

  it('rejects background requests and cross-origin nested-frame fetch/XHR requests', async () => {
    const fixture = createPayloadGateFixture();
    for (const options of [
      { navigation: false, resourceType: 'image' },
      { navigation: false, resourceType: 'fetch', childFrame: true, frameUrl: 'https://other-frame.example.test/apply-form' },
      { navigation: false, resourceType: 'xhr', childFrame: true, frameUrl: 'https://other-frame.example.test/apply-form' }
    ]) {
      const gate = new PlaywrightSubmissionPayloadGate();
      gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);
      const request = createInterceptedRequest(fixture.body, options);

      expect(await gate.inspect(request.route as never)).toBe('abort');
      expect(request.state.aborted).toBe(true);
      expect((await gate.wait(1000)).status).toBe('rejected');
    }
  });

  it('aborts a changed payload and unlocks only after reloading the same form URL', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);

    const changed = createInterceptedRequest(Buffer.from('first_name=Ada&csrf_token=changed'));
    expect(await gate.inspect(changed.route as never)).toBe('abort');
    expect(changed.state.aborted).toBe(true);
    expect((await gate.wait(1000)).status).toBe('rejected');
    expect(gate.status().available).toBe(false);

    gate.resetAfterNavigation('https://jobs.example.test/other-page');
    expect(gate.status().available).toBe(false);
    gate.resetAfterNavigation(fixture.pageUrl);
    expect(gate.status().available).toBe(true);
  });

  it('marks an interception failure uncertain instead of claiming the request was blocked', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);

    const changed = createInterceptedRequest(Buffer.from('first_name=Ada&csrf_token=changed'), { abortFails: true });
    expect(await gate.inspect(changed.route as never)).toBe('abort');
    expect((await gate.wait(1000)).status).toBe('uncertain');
  });

  it('preserves an uncertain result when request continuation finishes after the timeout', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);
    let releaseContinue!: () => void;
    const continuePromise = new Promise<void>((resolve) => { releaseContinue = resolve; });
    const request = createInterceptedRequest(fixture.body, { continuePromise });

    const inspection = gate.inspect(request.route as never);
    expect((await gate.wait(1000)).status).toBe('uncertain');
    releaseContinue();
    expect(await inspection).toBe('continued');
    expect((await gate.wait(1000)).status).toBe('uncertain');
  });

  it('correlates the response status only to the exact request released by the gate', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);
    const request = createInterceptedRequest(fixture.body);
    expect(await gate.inspect(request.route as never)).toBe('continued');

    gate.recordResponse({
      request: () => ({ ...request.request }),
      status: () => 200
    } as never);
    expect(gate.matchedResponseStatus()).toBeNull();

    gate.recordResponse({
      request: () => request.request,
      status: () => 202
    } as never);
    expect(gate.matchedResponseStatus()).toBe(202);
  });

  it('blocks WebSocket-based submission attempts while the gate is armed', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);

    gate.blockWebSocketMessage();
    const result = await gate.wait(1000);
    expect(result.status).toBe('rejected');
    expect(result.reason).toContain('WebSocket submission');
  });
});

describe('browser driver selection', () => {
  it('keeps the payload signing key outside employer-page JavaScript', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const capture = source.slice(
      source.indexOf('async captureSubmissionPayload(selector'),
      source.indexOf('async armSubmissionPayloadGate(snapshot')
    );
    expect(capture).toContain('crypto.subtle.digest');
    expect(capture).not.toContain('crypto.subtle.importKey');
    expect(capture).not.toContain('keyHex');
    expect(source).toContain('compareSubmissionPayloadRequest');
    expect(source).toContain("context.routeWebSocket('**/*'");
    expect(source).toContain('submissionPayloadGate.blockWebSocketMessage()');
    expect(source).not.toContain('server.send(message)');
    expect(source).toContain('Only a top-level employer form navigation or main-frame fetch/XHR can release the reviewed application payload.');
    expect(source).toContain("resourceType === 'fetch' || resourceType === 'xhr'");
    expect(source).toContain("gate.status = 'uncertain'");
    expect(source).toContain('submissionPayloadGate.recordResponse(response)');
    expect(source).toContain('response.request() === gate.matchedRequest');
    expect(source).toContain("polling: 'raf'");
    expect(source).toContain('this.page.waitForResponse((response) => this.submissionPayloadGate.isMatchedResponse(response)');
    expect(source).toContain('if (this.submissionPayloadGate.matchedResponseStatus() === null)');
    expect(source).not.toContain('if (this.submissionPayloadGate.matchedResponseStatus() !== null) return;');
  });

  it('installs one shared, read-only page helper for visibility and form snapshots', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const helpers = readFileSync(new URL('./browser-page-helpers.ts', import.meta.url), 'utf8');
    expect(driver).toContain("import { installBrowserPageHelpers } from './browser-page-helpers.js'");
    expect(driver).toContain('await installBrowserPageHelpers(page)');
    expect(driver).toContain('window.__maxerBrowserPageHelpers');
    expect(driver).toContain('helpers.hasApplicationForm()');
    expect(driver).not.toContain("form.querySelectorAll('input:not([type=\"hidden\"])");
    expect(helpers).toContain('Object.freeze({');
    expect(helpers).toContain('configurable: false');
    expect(helpers).toContain('writable: false');
  });

  it('keeps Nodriver automatic submission disabled until it can inspect request bodies', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const nodriverPage = source.slice(
      source.indexOf('class NodriverPage'),
      source.indexOf('class NodriverBrowserDriver')
    );
    expect(nodriverPage).toContain('supported: false');
    expect(nodriverPage).toContain('does not yet expose outgoing request-body interception');
  });

  it('preserves expected-current-value checks for native and custom Nodriver fields', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const nodriver = source.slice(source.indexOf('class NodriverLocator implements BrowserLocator'));
    expect(nodriver).toContain("...(options?.expectedCurrentValue !== undefined ? { expectedCurrentValue: options.expectedCurrentValue } : {})");
    expect(nodriver).toContain("await this.press('Control+A'");
    expect(nodriver).toContain("supervisor.request<{ typed: boolean }>('type_text'");
  });

  it('closes browser servers gracefully when the browser responds', async () => {
    let killed = false;
    const result = await closePlaywrightBrowserServer({
      close: async () => undefined,
      kill: async () => { killed = true; }
    }, 50);
    expect(result).toBe('closed');
    expect(killed).toBe(false);
  });

  it('kills browser servers when graceful shutdown hangs', async () => {
    let killed = false;
    const result = await closePlaywrightBrowserServer({
      close: () => new Promise<void>(() => undefined),
      kill: async () => { killed = true; }
    }, 5);
    expect(result).toBe('killed');
    expect(killed).toBe(true);
  });

  it('gives actionable instructions for common browser startup failures', () => {
    expect(classifyBrowserStartupError(new Error("Executable doesn't exist at /private/browser/chrome"), 'chromium', true)).toMatchObject({
      code: 'BROWSER_NOT_INSTALLED',
      message: expect.stringContaining('npx playwright install chromium')
    });
    expect(classifyBrowserStartupError(new Error("Chromium distribution 'chrome' is not found at /opt/google/chrome"), 'chrome', true)).toMatchObject({
      code: 'BROWSER_NOT_INSTALLED',
      message: expect.stringContaining('Install Google Chrome')
    });
    expect(classifyBrowserStartupError(new Error('Missing X server or $DISPLAY'), 'chrome', false)).toMatchObject({
      code: 'BROWSER_DISPLAY_UNAVAILABLE',
      message: expect.stringContaining('headless browser sessions')
    });
    expect(classifyBrowserStartupError(new Error('error while loading shared libraries: libnss3.so'), 'msedge', true)).toMatchObject({
      code: 'BROWSER_SYSTEM_DEPENDENCY_MISSING',
      message: expect.stringContaining('install-deps chromium')
    });
    expect(classifyBrowserStartupError(new Error('libnss3.so: cannot open shared object file'), 'msedge', true)).toMatchObject({
      code: 'BROWSER_SYSTEM_DEPENDENCY_MISSING',
      message: expect.stringContaining('install-deps chromium')
    });
  });

  it('fails closed when Tor is enabled but the local SOCKS5 listener is unavailable', async () => {
    delete process.env.MAXER_BROWSER_DRIVER;
    await expect(getBrowserDriver().start(
      '00000000-0000-4000-8000-000000000001',
      'https://jobs.lever.co/acme/apply',
      'lever',
      undefined,
      true,
      'jobs.lever.co',
      undefined,
      'chromium',
      true,
      1
    )).rejects.toMatchObject({ code: 'BROWSER_TOR_UNAVAILABLE' });
  });

  it('does not silently allow Tor when the experimental Nodriver runtime is selected', async () => {
    process.env.MAXER_BROWSER_DRIVER = 'nodriver';
    await expect(getBrowserDriver().start(
      '00000000-0000-4000-8000-000000000002',
      'https://jobs.lever.co/acme/apply',
      'lever',
      undefined,
      true,
      'jobs.lever.co',
      undefined,
      'chromium',
      true,
      9050
    )).rejects.toMatchObject({ code: 'BROWSER_TOR_UNSUPPORTED_DRIVER' });
  });

  it('keeps Playwright as the default driver', () => {
    delete process.env.MAXER_BROWSER_DRIVER;
    expect(getBrowserDriverName()).toBe('playwright');
    expect(getBrowserDriver().name).toBe('playwright');
  });

  it('selects nodriver only when explicitly enabled', () => {
    process.env.MAXER_BROWSER_DRIVER = 'nodriver';
    expect(getBrowserDriverName()).toBe('nodriver');
    expect(getBrowserDriver().name).toBe('nodriver');
  });

  it('rejects unsupported driver values instead of silently falling back', () => {
    process.env.MAXER_BROWSER_DRIVER = 'unknown';
    expect(() => getBrowserDriverName()).toThrow('MAXER_BROWSER_DRIVER must be playwright or nodriver.');
  });
});



describe('mutation-aware browser form scan cache', () => {
  it('uses cached visible-control scans for repeated application-form detection', () => {
    const source = readFileSync(new URL('./browser-page-helpers.ts', import.meta.url), 'utf8');
    const questionWorkflow = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    expect(source).toContain('new MutationObserver');
    expect(source).toContain('observer.takeRecords()');
    expect(source).toContain('cachedControlScan');
    expect(source).toContain('new WeakMap<Element');
    expect(questionWorkflow).toContain("control.setAttribute('data-maxer-question-uid', reviewedUid)");
    expect(source).toContain('const hasApplicationForm = (): boolean => {');
    const formCheck = source.slice(source.indexOf('const hasApplicationForm ='), source.indexOf('const cleanLabel ='));
    expect(formCheck).toContain('scanControls(');
    expect(formCheck).not.toContain('document.querySelectorAll');
  });
});

describe('active popup browser connectivity', () => {
  it('checks the current PlaywrightPage after a same-host popup is adopted', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    expect(source).toContain("isConnected: async () => !closed && browser?.isConnected() === true && !(await browserPage.isClosed())");
  });
});

describe('Nodriver evaluation argument transport', () => {
  it('bounds and JSON-serializes evaluateAll callback arguments in the private worker protocol', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const worker = readFileSync(new URL('../../../python/browser_worker.py', import.meta.url), 'utf8');
    expect(driver).toContain("JSON.stringify(argument ?? null)");
    expect(driver).toContain("Buffer.byteLength(serializedArgument, 'utf8') > 8192");
    expect(driver).toContain("argument: JSON.parse(serializedArgument) as unknown");
    expect(worker).toContain('argument_json = json.dumps(request.get("argument")');
    expect(worker).toContain('MAX_FIELD_BYTES');
    expect(worker).toContain(')(selected, " + argument_json + ")');
    expect(worker).toContain(')(element, " + argument_json + ")');
  });
});

describe('browser mutation version contract', () => {
  it('tracks user interaction and returns a page-specific mutation token', () => {
    const helper = readFileSync(new URL('./browser-page-helpers.ts', import.meta.url), 'utf8');
    expect(helper).toContain("['input', 'change', 'click']");
    expect(helper).toContain('characterData: true');
    expect(helper).toContain('documentToken');
    expect(helper).toContain('documentToken +');
    expect(helper).toContain('cachedControlScan = null');
  });

  it('disables caching when any permitted frame is uninstrumented or the frame cap is exceeded', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const implementation = source.slice(
      source.indexOf('async getMutationVersion(): Promise<string | null>'),
      source.indexOf('getSubmissionPayloadGateStatus(): BrowserSubmissionPayloadGateStatus', source.indexOf('async getMutationVersion(): Promise<string | null>'))
    );
    expect(implementation).toContain('frames.length > 6');
    expect(implementation).toContain('versions.some((value) => value === null)');
    expect(implementation).toContain('if (versions.some((value) => value === null)) return null;');
  });

  it('exposes versions only for permitted Playwright frames and keeps Nodriver conservative', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    expect(source).toContain('getMutationVersion?(): Promise<string | null>');
    expect(source).toContain('isPermittedApplicationFrameUrl(frame.url(), this.provider, this.expectedHost)');
    expect(source).toContain('async getMutationVersion(): Promise<string | null> { return null; }');
  });
});

describe('same-host iframe page inspection', () => {
  it('aggregates text, form visibility, and verification signals from permitted employer frames only', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const start = source.indexOf('async inspect(): Promise<BrowserPageInspection>', source.indexOf('class PlaywrightPage'));
    const end = source.indexOf('async scrollTo', start);
    const inspect = source.slice(start, end);
    expect(inspect).toContain('this.page.frames()');
    expect(inspect).toContain('isPermittedApplicationFrameUrl(frame.url(), this.provider, this.expectedHost)');
    expect(inspect).toContain('.slice(0, 6)');
    expect(inspect).toContain('inspected.some((entry) => entry.applicationFormVisible)');
    expect(inspect).toContain('inspected.map((entry) => entry.text)');
    expect(inspect).toContain('inspected.some((entry) => entry.verificationSignals.otpInputVisible)');
  });
});

describe('mutation-aware browser inspection cache', () => {
  it('reuses inspection snapshots only while the permitted DOM mutation version is unchanged', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const start = driver.indexOf('async inspect(): Promise<BrowserPageInspection>');
    const end = driver.indexOf('async scrollTo', start);
    const inspect = driver.slice(start, end);
    expect(inspect).toContain('getMutationVersion()');
    expect(inspect).toContain('cached.mutationVersion === mutationVersion');
    expect(inspect).toContain('afterMutationVersion === mutationVersion');
    expect(inspect).toContain('expiresAt: Date.now() + 250');
    expect(inspect).toContain('this.isPaused()');
  });
});

describe('popup and dialog guardrails', () => {
  it('pauses for employer JavaScript dialogs instead of silently dismissing them', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    expect(driver).toContain("page.on('popup', (popup) =>");
    expect(driver).toContain('browserPage.adoptPopup(popup');
    expect(driver).toContain("page.on('dialog', handleDialog)");
    expect(driver).toContain("popup.on('dialog', this.onDialog)");
    expect(driver).toContain("kind: 'javascript_dialog'");
    expect(driver).toContain('onAttention?.(attention)');
    expect(driver).toContain("event: 'browser.page.dialog_paused'");
    expect(driver).not.toContain('dialog.dismiss()');
    expect(driver).toContain("record('off_host_popup_blocked')");
  });

  it('resolves form selectors only from a single permitted frame', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    expect(driver).toContain('private async resolveFormLocator(selector: string)');
    expect(driver).toContain('matches.length > 1');
    expect(driver).toContain('multiple permitted frames');
    expect(driver).toContain('isPermittedApplicationFrameUrl(frame.url(), this.provider, this.expectedHost)');
  });
});

describe('provider-scoped API payload capture', () => {
  it('uses the Greenhouse request serializer before accepting a captured payload', async () => {
    const fixture = createPayloadGateFixture();
    const pageUrl = 'https://boards.greenhouse.io/jobs/123/apply';
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.armCapture(fixture.secretHex, pageUrl, 'greenhouse');
    const route = createInterceptedRequest(Buffer.from('first_name=Ada&last_name=Lovelace'), {
      url: 'https://boards.greenhouse.io/jobs/123/apply',
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      navigation: false,
      resourceType: 'fetch',
      frameUrl: pageUrl
    });
    expect(await gate.inspect(route.route as never)).toBe('abort');
    expect(route.state.aborted).toBe(true);
    expect((await gate.wait(1000)).status).toBe('captured');
    expect(gate.capturedSnapshot()?.rawBodyFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });


  it('does not capture an otherwise same-origin API write on an auxiliary path', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.armCapture(fixture.secretHex, fixture.pageUrl, 'lever');
    const route = createInterceptedRequest(Buffer.from(JSON.stringify({ file: 'resume.pdf' })), {
      url: 'https://jobs.example.test/api/v1/postings/123/attachments',
      method: 'POST',
      contentType: 'application/json',
      navigation: false,
      resourceType: 'fetch',
      frameUrl: fixture.pageUrl
    });
    expect(await gate.inspect(route.route as never)).toBe('abort');
    expect(route.state.aborted).toBe(true);
    expect(gate.capturedSnapshot()).toBeNull();
    expect((await gate.wait(1000)).status).toBe('rejected');
  });
});

describe('permitted employer application frames', () => {
  it('allows same-host HTTPS frames and trusted Greenhouse peer frames', () => {
    expect(isPermittedApplicationFrameUrl('https://jobs.lever.co/acme/application', 'lever', 'jobs.lever.co')).toBe(true);
    expect(isPermittedApplicationFrameUrl('https://attacker.invalid/application', 'lever', 'jobs.lever.co')).toBe(false);
    expect(isPermittedApplicationFrameUrl('http://jobs.lever.co/application', 'lever', 'jobs.lever.co')).toBe(false);
    expect(isPermittedApplicationFrameUrl('https://jobs.lever.co.evil.invalid/application', 'lever', 'jobs.lever.co')).toBe(false);
    expect(isPermittedApplicationFrameUrl('https://jobs.lever.co:8443/application', 'lever', 'jobs.lever.co')).toBe(false);
    expect(isPermittedApplicationFrameUrl('https://boards.greenhouse.io/embed/job_app', 'greenhouse', 'job-boards.greenhouse.io')).toBe(true);
    expect(isPermittedApplicationFrameUrl('https://boards.greenhouse.io.evil.invalid/embed/job_app', 'greenhouse', 'job-boards.greenhouse.io')).toBe(false);
  });

  it('allows submission-frame requests only on the exact HTTPS origin of the captured form action', () => {
    const action = 'https://jobs.example.test/apply';
    expect(isSameOriginSubmissionFrame('https://jobs.example.test/embed/app', action)).toBe(true);
    expect(isSameOriginSubmissionFrame('https://attacker.invalid/embed/app', action)).toBe(false);
    expect(isSameOriginSubmissionFrame('http://jobs.example.test/embed/app', action)).toBe(false);
    expect(isSameOriginSubmissionFrame('https://jobs.example.test:8443/embed/app', action)).toBe(false);
  });
});

describe('provider-scoped browser request hosts', () => {
  it('rejects requests to other ATS providers or hosts from the active session', () => {
    expect(isPermittedDriverHost('jobs.lever.co', 'greenhouse', 'job-boards.greenhouse.io')).toBe(false);
    expect(isPermittedDriverHost('myworkdayjobs.com', 'greenhouse', 'job-boards.greenhouse.io')).toBe(false);
    expect(isPermittedDriverHost('boards.greenhouse.io', 'greenhouse', 'job-boards.greenhouse.io')).toBe(true);
    expect(isPermittedDriverHost('boards.greenhouse.io.evil.invalid', 'greenhouse', 'job-boards.greenhouse.io')).toBe(false);
  });

  it('allows the active employer host and explicit verification/geocoding auxiliaries', () => {
    expect(isPermittedDriverHost('job-boards.greenhouse.io', 'greenhouse', 'job-boards.greenhouse.io')).toBe(true);
    expect(isPermittedDriverHost('www.google.com', 'greenhouse', 'job-boards.greenhouse.io')).toBe(true);
    expect(isPermittedDriverHost('api-geocode-earth-proxy.greenhouse.io', 'greenhouse', 'job-boards.greenhouse.io')).toBe(true);
    expect(isPermittedDriverHost('jobs.lever.co', 'lever', 'jobs.lever.co')).toBe(true);
  });
});


describe('unpermitted requests while the submission gate is armed', () => {
  it('blocks unrelated-host mutations without rejecting the reviewed employer submission', async () => {
    const fixture = createPayloadGateFixture();
    const gate = new PlaywrightSubmissionPayloadGate();
    gate.arm(fixture.snapshot, fixture.secretHex, fixture.pageUrl);

    const unrelated = createInterceptedRequest(fixture.body, {
      method: 'POST',
      url: 'https://analytics.example.test/events'
    });
    await gate.rejectUnpermittedRequest(unrelated.route as never);
    expect(unrelated.state.aborted).toBe(true);

    const reviewed = createInterceptedRequest(fixture.body);
    expect(await gate.inspect(reviewed.route as never)).toBe('continued');
    expect(reviewed.state.continued).toBe(true);
  });
});


describe('blocked browser host telemetry aggregation', () => {
  it('records normalized host and a count without retaining request URLs', () => {
    const counts = new Map<string, number>();
    expect(incrementBlockedBrowserHostCount(counts, 'API.Example.test')).toEqual({
      host: 'api.example.test',
      count: 1,
      shouldRecord: true
    });
    for (let index = 0; index < 8; index += 1) incrementBlockedBrowserHostCount(counts, 'api.example.test');
    expect(incrementBlockedBrowserHostCount(counts, 'api.example.test')).toEqual({
      host: 'api.example.test',
      count: 10,
      shouldRecord: true
    });
  });

  it('bounds the number of distinct hostnames retained per browser session', () => {
    const counts = new Map<string, number>();
    for (let index = 0; index < 100; index += 1) {
      expect(incrementBlockedBrowserHostCount(counts, 'host-' + index + '.example.test')).not.toBeNull();
    }
    expect(incrementBlockedBrowserHostCount(counts, 'extra.example.test')).toBeNull();
    expect(counts.size).toBe(100);
  });
});


describe('isolated employer browser context policy', () => {
  it('requests reduced motion and grants no browser permissions', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const context = source.slice(
      source.indexOf('const context = await browser.newContext'),
      source.indexOf('const submissionPayloadGate')
    );
    expect(context).toContain("reducedMotion: 'reduce'");
    expect(context).toContain('permissions: []');
    expect(context).toContain("serviceWorkers: 'block'");
  });
});


describe('blocked WebSocket telemetry', () => {
  it('records only a normalized host and count for blocked sockets', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const handler = source.slice(source.indexOf("context.routeWebSocket('**/*'"), source.indexOf('const page = await context.newPage()'));
    expect(handler).toContain('new URL(socket.url()).hostname.toLowerCase()');
    expect(handler).toContain("event: 'browser.network.websocket_blocked'");
    expect(handler).toContain('details: { provider, host: blocked.host, count: blocked.count }');
    expect(handler).not.toContain('details: { provider, url:');
    expect(handler).not.toContain('details: { provider, request:');
    expect(handler).not.toContain('socket.onMessage');
    expect(handler).not.toContain('socket.send');
  });

  it('bounds repeated host diagnostics to the first and every tenth event', () => {
    const counts = new Map<string, number>();
    expect(incrementBlockedBrowserHostCount(counts, 'JOBS.EXAMPLE.TEST')).toEqual({
      host: 'jobs.example.test', count: 1, shouldRecord: true
    });
    for (let count = 2; count <= 9; count += 1) {
      expect(incrementBlockedBrowserHostCount(counts, 'jobs.example.test')?.shouldRecord).toBe(false);
    }
    expect(incrementBlockedBrowserHostCount(counts, 'jobs.example.test')?.shouldRecord).toBe(true);
  });
});
