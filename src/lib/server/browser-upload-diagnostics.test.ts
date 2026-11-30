import { describe, expect, it } from 'vitest';
import type { Request, Response } from 'playwright';
import { BrowserUploadDiagnosticCollector } from './browser-upload-diagnostics.js';

function requestFixture(overrides: {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  resourceType?: string;
  body?: Buffer | null;
  failure?: string | null;
} = {}): Request {
  return {
    url: () => overrides.url ?? 'https://jobs.example.test/api/uploads/resume?token=must-not-be-retained',
    method: () => overrides.method ?? 'POST',
    headers: () => overrides.headers ?? {
      'content-type': 'multipart/form-data; boundary=fixture',
      'x-fixture': 'header-content-length-omitted'
    },
    resourceType: () => overrides.resourceType ?? 'xhr',
    postDataBuffer: () => overrides.body === undefined ? Buffer.from('multipart-payload') : overrides.body,
    failure: () => overrides.failure ? { errorText: overrides.failure } : null
  } as unknown as Request;
}

function responseFixture(request: Request, overrides: {
  status?: number;
  headers?: Record<string, string>;
} = {}): Response {
  return {
    request: () => request,
    status: () => overrides.status ?? 201,
    headers: () => overrides.headers ?? {
      'content-type': 'application/xml; charset=utf-8',
      'content-length': '32'
    }
  } as unknown as Response;
}

describe('browser upload network diagnostics', () => {
  it('captures bounded request metadata without retaining URL paths or query strings', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    const request = requestFixture();
    collector.observeRequest(request);
    expect(collector.stop()).toEqual([]);

    collector.start();
    expect(collector.isActive).toBe(true);
    collector.observeRequest(request);
    const events = collector.stop();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      host: 'jobs.example.test',
      routeClass: 'upload',
      method: 'POST',
      resourceType: 'xhr',
      phase: 'request',
      requestBytes: Buffer.byteLength('multipart-payload'),
      requestMime: 'multipart/form-data',
      responseMime: ''
    });
    expect(events[0]).not.toHaveProperty('url');
    expect(JSON.stringify(events)).not.toContain('must-not-be-retained');
    expect(collector.isActive).toBe(false);
  });

  it('uses a bounded content-length header only when it is trustworthy', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    const request = requestFixture({
      headers: {
        'content-type': 'multipart/form-data; boundary=fixture',
        'content-length': '100000001'
      }
    });
    collector.start();
    collector.observeRequest(request);
    expect(collector.stop()[0]?.requestBytes).toBe(Buffer.byteLength('multipart-payload'));
  });

  it('drops malformed or oversized MIME metadata', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    const request = requestFixture({
      headers: { 'content-type': 'x'.repeat(180) + '/fixture' }
    });
    collector.start();
    collector.observeRequest(request);
    expect(collector.stop()[0]?.requestMime).toBe('');
  });

  it('correlates a response with its request and classifies the HTTP result', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    const request = requestFixture();
    collector.start();
    collector.observeRequest(request);
    collector.observeResponse(responseFixture(request, { status: 422 }));
    expect(collector.stop()).toMatchObject([
      { phase: 'request', status: null },
      {
        phase: 'response',
        status: 422,
        responseErrorCategory: 'validation_rejected',
        responseMime: 'application/xml',
        responseBytes: 32
      }
    ]);
  });

  it('records a failed network request with a sanitized failure code', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    const request = requestFixture({ failure: 'net::ERR_CONNECTION_RESET' });
    collector.start();
    collector.observeRequest(request);
    collector.observeFailure(request);
    expect(collector.stop()).toMatchObject([
      { phase: 'request' },
      { phase: 'failed', failureCode: 'net::ERR_CONNECTION_RESET', status: null }
    ]);
  });

  it('replaces unexpected failure text rather than storing free-form details', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    const request = requestFixture({ failure: 'Sensitive user value from a malformed driver response' });
    collector.start();
    collector.observeRequest(request);
    collector.observeFailure(request);
    expect(collector.stop()[1]?.failureCode).toBe('NETWORK_FAILURE');
  });

  it('ignores responses for requests that were not classified as uploads', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    const request = requestFixture({
      url: 'https://jobs.example.test/assets/app.js',
      method: 'GET',
      headers: { 'content-type': 'text/javascript' },
      resourceType: 'script',
      body: null
    });
    collector.start();
    collector.observeRequest(request);
    collector.observeResponse(responseFixture(request));
    expect(collector.stop()).toEqual([]);
  });

  it('bounds retained events and outstanding request references to 32', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    collector.start();
    const requests = Array.from({ length: 40 }, (_, index) =>
      requestFixture({ url: 'https://jobs.example.test/uploads/' + index })
    );
    for (const request of requests) collector.observeRequest(request);
    collector.observeResponse(responseFixture(requests[0]!));
    const events = collector.stop();
    expect(events).toHaveLength(32);
    expect(events.every((event) => event.phase === 'request')).toBe(true);
    expect(events[0]?.host).toBe('jobs.example.test');
  });

  it('resets event history between attempts and ignores late events after stop', () => {
    const collector = new BrowserUploadDiagnosticCollector();
    const previous = requestFixture({ url: 'https://jobs.example.test/uploads/previous' });
    const current = requestFixture({ url: 'https://jobs.example.test/uploads/current' });
    collector.start();
    collector.observeRequest(previous);
    collector.stop();

    collector.start();
    collector.observeResponse(responseFixture(previous));
    collector.observeRequest(current);
    const events = collector.stop();
    expect(events).toHaveLength(1);
    expect(events[0]?.phase).toBe('request');
    expect(events[0]?.host).toBe('jobs.example.test');
  });
});
