import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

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
