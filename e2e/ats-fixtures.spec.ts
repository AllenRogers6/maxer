import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { BrowserUploadDiagnosticCollector, attachBrowserUploadDiagnosticListeners } from '../src/lib/server/browser-upload-diagnostics.js';

test('serves a composite ATS fixture and replays its submission through HAR', async ({ page }) => {
  const html = await readFile(new URL('./fixtures/ats-composite.html', import.meta.url), 'utf8');
  const har = JSON.parse(await readFile(new URL('./fixtures/ats-submit.har', import.meta.url), 'utf8')) as {
    log: { entries: Array<{ request: { url: string } }> };
  };
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(html);
      return;
    }
    response.writeHead(404, { 'content-type': 'text/plain' });
    response.end('Fixture route not found.');
  });
  const directory = await mkdtemp(join(tmpdir(), 'maxer-ats-har-'));
  try {
    await new Promise<void>((resolveListen, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolveListen());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('The ATS fixture server did not bind a TCP port.');
    const origin = 'http://127.0.0.1:' + address.port;
    har.log.entries[0]!.request.url = origin + '/api/submit';
    const harPath = join(directory, 'ats-submit.har');
    await writeFile(harPath, JSON.stringify(har));
    await page.routeFromHAR(harPath, { url: '**/api/submit', notFound: 'abort' });
    await page.goto(origin);

    await page.getByLabel('First name').fill('Alex Morgan');
    await page.getByLabel('Email').fill('alex.morgan@example.test');
    await page.getByLabel('Country code').selectOption('+1');
    await page.getByLabel('Phone number').fill('612-555-0138');
    await page.getByRole('combobox', { name: 'Position' }).fill('Customer');
    await page.getByRole('option', { name: 'Customer Support Associate' }).click();
    await page.getByLabel('Resume').setInputFiles({
      name: 'alex-morgan-resume.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7 fixture')
    });
    await expect(page.locator('#resume-name')).toHaveText('alex-morgan-resume.pdf');
    await expect(page.locator('#role-value')).toHaveValue('Customer Support Associate');

    const responsePromise = page.waitForResponse((response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/submit'
    );
    await page.getByRole('button', { name: 'Submit application' }).click();
    const submissionResponse = await responsePromise;
    expect(submissionResponse.status()).toBe(200);
    await expect(page.locator('#submission-result')).toHaveText('Submission receipt: fixture-ats-001');
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    await rm(directory, { recursive: true, force: true });
  }
});


test('captures a real Chromium multipart upload request and response without URL details', async ({ page }) => {
  const html = `<!doctype html>
    <html><body>
      <label for="resume">Resume</label>
      <input id="resume" type="file" accept=".pdf">
      <output id="upload-status"></output>
      <script>
        document.querySelector('#resume').addEventListener('change', async (event) => {
          const form = new FormData();
          form.append('resume', event.currentTarget.files[0]);
          const response = await fetch('/api/uploads/resume?private=fixture', { method: 'POST', body: form });
          document.querySelector('#upload-status').textContent = String(response.status);
        });
      </script>
    </body></html>`;
  const uploadBytes = Buffer.concat([
    Buffer.from('%PDF-1.7\\n'),
    Buffer.alloc(1024, 0x5a),
    Buffer.from('\\n%%EOF')
  ]);
  let receivedUploadBody: Buffer | null = null;
  let receivedUploadContentType = '';
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(html);
      return;
    }
    if (request.method === 'POST' && request.url?.startsWith('/api/uploads/resume')) {
      receivedUploadContentType = request.headers['content-type'] ?? '';
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      request.on('end', () => {
        receivedUploadBody = Buffer.concat(chunks);
        const body = Buffer.from('<uploaded>true</uploaded>');
        response.writeHead(201, {
          'content-type': 'application/xml; charset=utf-8',
          'content-length': String(body.byteLength)
        });
        response.end(body);
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolveListen());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The upload fixture server did not bind a TCP port.');
  const origin = 'http://127.0.0.1:' + address.port;
  const collector = new BrowserUploadDiagnosticCollector();
  try {
    attachBrowserUploadDiagnosticListeners(page, collector);
    collector.start();
    await page.goto(origin);
    await page.getByLabel('Resume').setInputFiles({
      name: 'fixture-resume.pdf',
      mimeType: 'application/pdf',
      buffer: uploadBytes
    });
    await expect(page.locator('#upload-status')).toHaveText('201');
    const events = collector.stop();
    expect(events.map((event) => event.phase)).toEqual(['request', 'response']);
    expect(receivedUploadContentType).toMatch(/^multipart\\/form-data;\\s*boundary=/i);
    expect(receivedUploadBody).not.toBeNull();
    expect(receivedUploadBody!.byteLength).toBeGreaterThan(uploadBytes.byteLength);
    expect(receivedUploadBody!.includes(uploadBytes)).toBe(true);
    expect(events).toMatchObject([
      {
        host: '127.0.0.1',
        routeClass: 'upload',
        method: 'POST',
        resourceType: 'fetch',
        phase: 'request',
        requestMime: 'multipart/form-data'
      },
      {
        host: '127.0.0.1',
        routeClass: 'upload',
        method: 'POST',
        resourceType: 'fetch',
        phase: 'response',
        status: 201,
        responseMime: 'application/xml'
      }
    ]);
    expect(JSON.stringify(events)).not.toContain('private=fixture');
    expect(JSON.stringify(events)).not.toContain('/api/uploads/');
  } finally {
    collector.stop();
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  }
});


test('captures a real Chromium upload network failure', async ({ page }) => {
  const html = `<!doctype html>
    <html><body>
      <label for="resume">Resume</label>
      <input id="resume" type="file" accept=".pdf">
      <output id="upload-status"></output>
      <script>
        document.querySelector('#resume').addEventListener('change', async (event) => {
          const form = new FormData();
          form.append('resume', event.currentTarget.files[0]);
          try {
            await fetch('/api/uploads/failure?private=fixture', { method: 'POST', body: form });
            document.querySelector('#upload-status').textContent = 'unexpected response';
          } catch {
            document.querySelector('#upload-status').textContent = 'network failure';
          }
        });
      </script>
    </body></html>`;
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(html);
  });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolveListen());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The upload failure fixture server did not bind a TCP port.');
  const collector = new BrowserUploadDiagnosticCollector();
  try {
    attachBrowserUploadDiagnosticListeners(page, collector);
    collector.start();
    await page.route('**/api/uploads/failure*', (route) => route.abort('failed'));
    await page.goto('http://127.0.0.1:' + address.port);
    await page.getByLabel('Resume').setInputFiles({
      name: 'fixture-resume.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7 browser upload failure fixture')
    });
    await expect(page.locator('#upload-status')).toHaveText('network failure');
    const events = collector.stop();
    expect(events.map((event) => event.phase)).toEqual(['request', 'failed']);
    expect(events[1]).toMatchObject({
      host: '127.0.0.1',
      routeClass: 'upload',
      method: 'POST',
      resourceType: 'fetch',
      phase: 'failed',
      status: null
    });
    expect(events[1]?.failureCode).toBeTruthy();
    expect(JSON.stringify(events)).not.toContain('private=fixture');
  } finally {
    collector.stop();
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  }
});
