import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { attachSelectedApplicationDocumentsForSession } from '../src/lib/server/browser-assistance-attachments.js';
import { PlaywrightBrowserDriver, setBrowserDriverFactoryForTest } from '../src/lib/server/browser-driver.js';
import type {
  BrowserAttachmentRuntime,
  BrowserAttachmentSession
} from '../src/lib/server/browser-assistance-attachments.js';
import type { BrowserPage } from '../src/lib/server/browser-driver.js';
import type { BrowserUploadNetworkDiagnostic } from '../src/lib/server/browser-upload-diagnostics.js';
import { runApplicationAutoApply } from '../src/lib/server/application-auto-apply.js';
import { saveApplicationAdapter, getActiveApplicationSessionItemForApplication } from '../src/lib/server/application-automation.js';
import { addConnectedAccount, listSupportedAccountPlatforms } from '../src/lib/server/connected-accounts.js';
import { createVault } from '../src/lib/server/vault.js';
import { stopApplicationBrowserAssistance } from '../src/lib/server/browser-assistance.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import {
  GET as getSubmissionPreviewRoute,
  POST as postSubmissionApprovalRoute
} from '../src/routes/api/application-sessions/[id]/items/[itemId]/submission/+server.js';

process.env.MAXER_DATA_DIR ??= process.env.MAXER_PLAYWRIGHT_EXACT_DATA_DIR ?? resolve('.playwright-data');
process.env.MAXER_TEST_COMPONENT_HARNESS ??= '1';

function makeResumePdf(): Buffer {
  const newline = String.fromCharCode(10);
  const lines = [
    'Morgan Lee',
    'Minneapolis MN',
    'morgan.lee@example.test',
    'Support Engineer',
    'Customer service and technical troubleshooting'
  ];
  const stream = 'BT /F1 12 Tf 72 740 Td (' +
    lines.join(') Tj 0 -18 Td (') + ') Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>' + newline +
      'stream' + newline + stream + newline + 'endstream'
  ];
  let output = '%PDF-1.7' + newline;
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(output, 'binary'));
    output += (index + 1) + ' 0 obj' + newline + objects[index] + newline + 'endobj' + newline;
  }
  const xrefOffset = Buffer.byteLength(output, 'binary');
  output += 'xref' + newline + '0 ' + (objects.length + 1) + newline + '0000000000 65535 f ' + newline;
  for (const offset of offsets.slice(1)) output += String(offset).padStart(10, '0') + ' 00000 n ' + newline;
  output += 'trailer' + newline + '<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>' + newline +
    'startxref' + newline + xrefOffset + newline + '%%EOF' + newline;
  return Buffer.from(output, 'binary');
}

const LIFECYCLE_PASSWORD = 'maxer-lifecycle-e2e-password';

test.afterEach(async ({ page }) => {
  const status = await page.request.get('/api/auth/status');
  if (!status.ok()) return;
  const state = await status.json() as { initialized: boolean; authenticated: boolean };
  if (!state.initialized || !state.authenticated) return;
  const deleted = await page.request.post('/api/data/delete', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: { password: LIFECYCLE_PASSWORD, confirmation: 'DELETE' }
  });
  expect(deleted.status(), 'application lifecycle workspace cleanup').toBe(200);
});

function createInProcessRouteEvent(
  method: 'GET' | 'POST',
  path: string,
  params: Record<string, string>,
  body?: unknown
): never {
  const url = new URL(path, 'http://127.0.0.1:4173');
  const hasBody = body !== undefined;
  const request = new Request(url, {
    method,
    headers: {
      origin: 'http://127.0.0.1:4173',
      ...(hasBody ? { 'content-type': 'application/json' } : {})
    },
    ...(hasBody ? { body: JSON.stringify(body) } : {})
  });
  const owner = getDatabase().sqlite.prepare('SELECT id FROM owners ORDER BY id LIMIT 1').get() as { id: number } | undefined;
  if (!owner) throw new Error('The managed Auto Apply E2E owner is missing.');
  return {
    locals: { ownerId: owner.id, requestId: 'managed-auto-apply-e2e' },
    params,
    url,
    request
  } as never;
}

async function createOwner(page: Page): Promise<void> {
  await page.context().clearCookies();
  await page.goto('/?setup=account');
  await expect(page.getByRole('heading', { name: 'Set up Maxer' })).toBeVisible();
  const password = LIFECYCLE_PASSWORD;
  await page.getByLabel('Create a password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create local account' }).click();
  await page.waitForURL('**/onboarding');
  await page.getByLabel('Full name').fill('Morgan Lee');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Search location').fill('Minneapolis, MN');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('I reviewed these details and confirm they accurately represent my profile and job-search preferences.').check();
  await page.getByRole('button', { name: 'Finish setup and open Maxer' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  const localAiSetup = page.getByRole('dialog', { name: 'Set up private, on-device AI' });
  await localAiSetup.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  if (await localAiSetup.isVisible()) await localAiSetup.getByRole('button', { name: 'Not now' }).click();
}

test('Auto Apply review gates, session recovery, Chromium attachment transfer, and submission evidence', async ({ page }) => {
  test.setTimeout(180_000);
  await createOwner(page);

  const jobResponse = await page.request.post('/api/jobs', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: {
      title: 'Application Lifecycle Support Engineer',
      employerName: 'Synthetic Lifecycle Employer',
      locationText: 'Remote · US',
      url: 'https://jobs.lever.co/maxer-lifecycle/support-engineer',
      descriptionText: 'Customer support, troubleshooting, documentation, and clear communication.'
    }
  });
  expect(jobResponse.status()).toBe(201);
  const job = await jobResponse.json() as { id: string };

  const resumeResponse = await page.request.post('/api/resumes', {
    headers: { origin: 'http://127.0.0.1:4173' },
    multipart: {
      file: {
        name: 'morgan-lee-lifecycle-resume.pdf',
        mimeType: 'application/pdf',
        buffer: makeResumePdf()
      }
    }
  });
  expect(resumeResponse.status()).toBe(201);
  const resumePayload = await resumeResponse.json() as { resume: { id: string } };

  const applicationResponse = await page.request.post('/api/applications', { headers: { origin: 'http://127.0.0.1:4173' }, data: { jobId: job.id } });
  expect(applicationResponse.status()).toBe(201);
  const applicationPayload = await applicationResponse.json() as { id: string };
  const applicationId = applicationPayload.id;

  const unsupportedJob = await page.request.post('/api/jobs', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: {
      title: 'Unsupported adapter preflight fixture',
      employerName: 'Synthetic Unsupported Employer',
      locationText: 'Remote · US',
      url: 'https://example.com/careers/application'
    }
  });
  expect(unsupportedJob.status()).toBe(201);
  const unsupportedJobPayload = await unsupportedJob.json() as { id: string };
  const unsupportedApplication = await page.request.post('/api/applications', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: { jobId: unsupportedJobPayload.id }
  });
  expect(unsupportedApplication.status()).toBe(201);
  const unsupportedApplicationPayload = await unsupportedApplication.json() as { id: string };

  const emptyPreflight = await page.request.post('/api/applications/' + unsupportedApplicationPayload.id + '/auto-apply', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: { action: 'start' }
  });
  expect(emptyPreflight.status()).toBe(409);
  expect((await emptyPreflight.json() as { error: string }).error).toMatch(/permission|employer|supported/i);
  expect(await (await page.request.get('/api/applications/' + unsupportedApplicationPayload.id + '/auto-apply')).json())
    .toEqual({ state: null });

  const preparation = await page.request.patch('/api/applications/' + applicationId + '/preparation', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: { resumeId: resumePayload.resume.id, tailoringId: null, coverLetterId: null, attachmentIds: [] }
  });
  expect(preparation.status()).toBe(200);
  const review = await page.request.post('/api/applications/' + applicationId + '/review', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: { action: 'approve' }
  });
  expect(review.status()).toBe(200);

  const sessionResponse = await page.request.post('/api/application-sessions', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: { applicationIds: [applicationId], mode: 'prepare', maxConcurrency: 1, dailyQuota: 4 }
  });
  expect(sessionResponse.status()).toBe(201);
  const sessionPayload = await sessionResponse.json() as {
    session: { id: string; items: Array<{ id: string }> };
  };
  const sessionId = sessionPayload.session.id;
  const itemId = sessionPayload.session.items[0]!.id;

  const firstClaim = await page.request.post('/api/application-sessions/' + sessionId + '/next', { headers: { origin: 'http://127.0.0.1:4173' } });
  expect(firstClaim.status()).toBe(200);
  expect(await firstClaim.json()).toMatchObject({ item: { id: itemId, status: 'preparing', attempts: 1 } });

  const pause = await page.request.patch('/api/application-sessions/' + sessionId, { headers: { origin: 'http://127.0.0.1:4173' }, data: { action: 'pause' } });
  expect(pause.status()).toBe(200);
  const resume = await page.request.patch('/api/application-sessions/' + sessionId, { headers: { origin: 'http://127.0.0.1:4173' }, data: { action: 'resume' } });
  expect(resume.status()).toBe(200);

  const secondClaim = await page.request.post('/api/application-sessions/' + sessionId + '/next', { headers: { origin: 'http://127.0.0.1:4173' } });
  expect(await secondClaim.json()).toMatchObject({ item: { id: itemId, status: 'preparing', attempts: 2 } });
  const failedPreparation = await page.request.patch(
    '/api/application-sessions/' + sessionId + '/items/' + itemId,
    { headers: { origin: 'http://127.0.0.1:4173' }, data: { action: 'failed', message: 'Synthetic retryable preparation failure.' } }
  );
  expect(failedPreparation.status()).toBe(200);
  const retry = await page.request.patch(
    '/api/application-sessions/' + sessionId + '/items/' + itemId,
    { headers: { origin: 'http://127.0.0.1:4173' }, data: { action: 'retry' } }
  );
  expect(retry.status()).toBe(200);
  const thirdClaim = await page.request.post('/api/application-sessions/' + sessionId + '/next', { headers: { origin: 'http://127.0.0.1:4173' } });
  expect(await thirdClaim.json()).toMatchObject({ item: { id: itemId, status: 'preparing', attempts: 3 } });

  let uploadFileSize = 0;
  let uploadFileSha256 = '';
  let uploadContentType = '';
  const fixtureMarkup = `<!doctype html>
    <html><head><title>Synthetic Lever application</title></head><body>
      <form class="application-form">
        <div data-testid="field">
          <label for="resume-file">Upload resume</label>
          <input id="resume-file" name="resume" type="file" accept=".pdf" required>
          <span id="resume-file-name"></span>
          <button id="remove-resume" type="button" hidden>Remove</button>
          <span id="upload-error" role="alert"></span>
        </div>
      </form>
      <script>
        const input = document.querySelector('#resume-file');
        input.addEventListener('change', async () => {
          const file = input.files && input.files[0];
          if (!file) return;
          const form = new FormData();
          form.append('resume', file);
          const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
          const fileSha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
          const response = await fetch('/uploads', {
            method: 'POST',
            body: form,
            headers: {
              'x-maxer-fixture-file-size': String(file.size),
              'x-maxer-fixture-file-sha256': fileSha256
            }
          });
          if (response.ok) {
            const upload = await response.json();
            if (typeof upload.attachmentId !== 'string' || !upload.attachmentId) {
              document.querySelector('#upload-error').textContent = 'Upload response was invalid';
              return;
            }
            input.removeAttribute('name');
            const reference = document.createElement('input');
            reference.type = 'hidden';
            reference.name = 'resume';
            reference.value = upload.attachmentId;
            reference.dataset.maxerUploadReference = 'true';
            input.form?.append(reference);
            document.querySelector('#resume-file-name').textContent = file.name;
            document.querySelector('#remove-resume').hidden = false;
          } else {
            document.querySelector('#upload-error').textContent = 'Upload failed';
          }
        });
      </script>
    </body></html>`;
  const driver = new PlaywrightBrowserDriver(async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'jobs.lever.co') return null;
    if (request.method === 'POST' && url.pathname === '/uploads') {
      uploadFileSize = Number(request.headers['x-maxer-fixture-file-size'] ?? 0);
      uploadFileSha256 = request.headers['x-maxer-fixture-file-sha256'] ?? '';
      uploadContentType = request.headers['content-type'] ?? '';
      return {
        status: 201,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accepted: true, attachmentId: 'lever-resume-attachment-12345' })
      };
    }
    return {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: fixtureMarkup
    };
  });
  const managedBrowserSession = await driver.start(
    'application-lifecycle-' + applicationId,
    'https://jobs.lever.co/maxer-lifecycle/application',
    'lever',
    undefined,
    true,
    'jobs.lever.co'
  );
  expect(await managedBrowserSession.isConnected()).toBe(true);
  const rawBrowserPage = managedBrowserSession.page;
  let capturedDiagnostics: BrowserUploadNetworkDiagnostic[] = [];
  const browserPage = new Proxy(rawBrowserPage, {
    get(target, property) {
      if (property === 'stopUploadDiagnostics') {
        return () => {
          capturedDiagnostics = target.stopUploadDiagnostics?.() ?? [];
          return capturedDiagnostics;
        };
      }
      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    }
  }) as BrowserPage;
  const attachmentSession: BrowserAttachmentSession = {
    details: { applicationId, provider: 'lever', host: 'jobs.lever.co' },
    page: browserPage,
    driverSession: managedBrowserSession,
    verifiedAttachments: [],
    pendingAttachments: []
  };
  const attachmentRuntime: BrowserAttachmentRuntime = {
    getSession: (requestedApplicationId) => requestedApplicationId === applicationId ? attachmentSession : null,
    requireApplicationCapability: () => ({ host: 'jobs.lever.co' }),
    requireRunningBrowserSession: async (session) => {
      if (!(await session.driverSession.isConnected()) || await session.page.isClosed()) {
        throw new Error('The managed Chromium browser session is no longer connected.');
      }
    }
  };

  try {
    const attached = await attachSelectedApplicationDocumentsForSession(applicationId, attachmentRuntime);
    expect(uploadFileSize).toBe(makeResumePdf().length);
    expect(uploadFileSha256).toBe(createHash('sha256').update(makeResumePdf()).digest('hex'));
    expect(uploadContentType).toMatch(/^multipart\/form-data;\s*boundary=/i);
    expect(attached).toEqual({
      attachedCount: 1,
      attachedFiles: ['morgan-lee-lifecycle-resume.pdf'],
      notAttached: []
    });
    expect(attachmentSession.pendingAttachments).toEqual([]);
    expect(attachmentSession.verifiedAttachments).toHaveLength(1);
    expect(attachmentSession.verifiedAttachments[0]?.files[0]).toMatchObject({
      name: 'morgan-lee-lifecycle-resume.pdf',
      evidenceSource: 'maxer_upload_verified',
      documentType: 'uploaded_resume',
      format: 'pdf',
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/)
    });
    expect(capturedDiagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ phase: 'request', routeClass: 'upload', method: 'POST' }),
      expect.objectContaining({ phase: 'response', status: 201, routeClass: 'upload' })
    ]));
    expect(JSON.stringify(capturedDiagnostics)).not.toContain('/uploads');

    await managedBrowserSession.pause();
    expect(await managedBrowserSession.isPaused()).toBe(true);
    await managedBrowserSession.resume();
    expect(await managedBrowserSession.isPaused()).toBe(false);
  } finally {
    await managedBrowserSession.close();
  }

  const ready = await page.request.patch(
    '/api/application-sessions/' + sessionId + '/items/' + itemId,
    { headers: { origin: 'http://127.0.0.1:4173' }, data: { action: 'mark_ready' } }
  );
  expect(ready.status()).toBe(200);

  const submissionPreviewResponse = await page.request.get(
    '/api/application-sessions/' + sessionId + '/items/' + itemId + '/submission'
  );
  expect(submissionPreviewResponse.status()).toBe(200);
  const submissionPreview = await submissionPreviewResponse.json() as {
    preview: { canSubmit: boolean; reasons: string[] };
  };
  expect(submissionPreview.preview.canSubmit).toBe(false);
  expect(submissionPreview.preview.reasons.join(' ')).toMatch(/permission|browser|submission/i);

  const manualEvidence = await page.request.patch(
    '/api/application-sessions/' + sessionId + '/items/' + itemId,
    { headers: { origin: 'http://127.0.0.1:4173' }, data: { action: 'record_submitted', confirmed: true } }
  );
  expect(manualEvidence.status()).toBe(200);
  const finalSession = await page.request.get('/api/application-sessions/' + sessionId);
  expect(await finalSession.json()).toMatchObject({
    session: { status: 'completed', items: [{ id: itemId, status: 'submitted' }] }
  });
  const finalApplications = await page.request.get('/api/applications');
  const finalApplicationRows = await finalApplications.json() as {
    applications: Array<{ id: string; status: string }>;
  };
  expect(finalApplicationRows.applications).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: applicationId, status: 'applied' }),
    expect.objectContaining({ id: unsupportedApplicationPayload.id, status: 'saved' })
  ]));

  // Exercise the production Auto Apply service with its normal browser-assistance
  // session manager and a real managed Chromium driver. Only the employer host's
  // HTTP responses are replaced; all navigation, form inspection, file input,
  // multipart transfer, and queue transitions run through production code.
  const autoApplyJob = await page.request.post('/api/jobs', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: {
      title: 'Managed Browser Auto Apply Support Engineer',
      employerName: 'Synthetic Managed Browser Employer',
      locationText: 'Remote · US',
      url: 'https://jobs.lever.co/maxer-managed-auto-apply/application',
      descriptionText: 'Troubleshoot software systems, support customers, and document technical resolutions.'
    }
  });
  expect(autoApplyJob.status()).toBe(201);
  const autoApplyJobPayload = await autoApplyJob.json() as { id: string };
  const autoApplyApplicationResponse = await page.request.post('/api/applications', {
    headers: { origin: 'http://127.0.0.1:4173' },
    data: { jobId: autoApplyJobPayload.id }
  });
  expect(autoApplyApplicationResponse.status()).toBe(201);
  const autoApplyApplication = await autoApplyApplicationResponse.json() as { id: string };

  const autoApplyPreparation = await page.request.patch(
    '/api/applications/' + autoApplyApplication.id + '/preparation',
    {
      headers: { origin: 'http://127.0.0.1:4173' },
      data: { resumeId: resumePayload.resume.id, tailoringId: null, coverLetterId: null, attachmentIds: [] }
    }
  );
  expect(autoApplyPreparation.status()).toBe(200);

  await createVault('managed-browser-auto-apply-vault-password');
  const lever = listSupportedAccountPlatforms().find((platform) => platform.id === 'lever');
  expect(lever, 'the seeded Lever platform must be available').toBeTruthy();
  const browserAccount = addConnectedAccount({
    platformId: lever!.id,
    displayName: 'Synthetic managed-browser test account',
    status: 'connected'
  });
  const adapter = saveApplicationAdapter({
    platformId: 'lever',
    employerName: 'Synthetic Managed Browser Employer',
    host: 'jobs.lever.co',
    evidenceUrl: 'https://jobs.lever.co/maxer-managed-auto-apply/application',
    permissionNotes: 'Synthetic local browser fixture; no real employer is contacted.',
    capabilities: ['open', 'autofill', 'attach_documents', 'submit'],
    inheritPermissionDefaults: false,
    permissionConfirmed: true,
    maxDailySubmissions: 1,
    maxConcurrency: 1
  });
  expect(adapter.permissionStatus).toBe('approved');
  expect(adapter.allowedCapabilities).toEqual(['open', 'autofill', 'attach_documents', 'submit']);

  let managedUploadFileSize = 0;
  let managedUploadFileSha256 = '';
  let managedUploadContentType = '';
  let managedUploadResponseStatus: number | null = null;
  let managedSubmissionCount = 0;
  let managedSubmissionBody = Buffer.alloc(0);
  const managedFixtureMarkup = `<!doctype html>
    <html><head><title>Synthetic Lever application</title></head><body>
      <main><h1>Application form</h1>
        <form class="application-form" method="post" action="/confirmation" enctype="multipart/form-data">
          <div data-testid="field">
            <label for="resume-file">Upload resume</label>
            <input id="resume-file" name="resume" type="file" accept=".pdf" required>
            <span id="resume-file-name"></span>
            <button id="remove-resume" type="button" hidden>Remove</button>
            <span id="upload-error" role="alert"></span>
          </div>
          <div data-testid="field">
            <label for="role-motivation">Why are you interested in this role?</label>
            <textarea id="role-motivation" name="roleMotivation" required>I have reviewed this synthetic employer response and will confirm its contents before submission.</textarea>
          </div>
          <button type="submit" aria-label="Submit application">Submit application</button>
        </form>
      </main>
      <script>
        const input = document.querySelector('#resume-file');
        input.addEventListener('change', async () => {
          const file = input.files && input.files[0];
          if (!file) return;
          const form = new FormData();
          form.append('resume', file);
          const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
          const fileSha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
          const response = await fetch('/uploads', {
            method: 'POST',
            body: form,
            headers: {
              'x-maxer-fixture-file-size': String(file.size),
              'x-maxer-fixture-file-sha256': fileSha256
            }
          });
          if (response.ok) {
            document.querySelector('#resume-file-name').textContent = file.name;
            document.querySelector('#remove-resume').hidden = false;
          } else {
            document.querySelector('#upload-error').textContent = 'Upload failed';
          }
        });
      </script>
    </body></html>`;
  const releaseBrowserDriver = setBrowserDriverFactoryForTest(() => new PlaywrightBrowserDriver(async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'jobs.lever.co') return null;
    if (request.method === 'POST' && url.pathname === '/uploads') {
      managedUploadFileSize = Number(request.headers['x-maxer-fixture-file-size'] ?? 0);
      managedUploadFileSha256 = request.headers['x-maxer-fixture-file-sha256'] ?? '';
      managedUploadContentType = request.headers['content-type'] ?? '';
      managedUploadResponseStatus = 201;
      return {
        status: 201,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accepted: true })
      };
    }
    if (request.method === 'POST' && url.pathname === '/confirmation') {
      const syntheticSubmissionBody = Buffer.from(request.body ?? Buffer.alloc(0));
      return {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<!doctype html><html><head><title>Application confirmation</title></head><body><main><h1>Thank you for applying</h1><p>Application received.</p><p>Application reference: SYNTH-LEVER-12345</p></main></body></html>',
        submission: true,
        onSubmissionFulfilled: () => {
          managedSubmissionCount += 1;
          managedSubmissionBody = Buffer.from(syntheticSubmissionBody);
        }
      };
    }
    return {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: managedFixtureMarkup
    };
  }));

  try {
    getDatabase().sqlite.prepare(
      'UPDATE preferences SET browser_headless = 1 WHERE id = 1'
    ).run();
    const autoApplyResult = await runApplicationAutoApply({
      applicationId: autoApplyApplication.id,
      accountId: browserAccount.id,
      action: 'start'
    });
    expect(autoApplyResult.applicationId).toBe(autoApplyApplication.id);
    expect(['paused', 'awaiting_approval']).toContain(autoApplyResult.status);
    expect(managedUploadResponseStatus).toBe(201);
    expect(managedUploadFileSize).toBe(makeResumePdf().length);
    expect(managedUploadFileSha256).toBe(createHash('sha256').update(makeResumePdf()).digest('hex'));
    expect(managedUploadContentType).toMatch(/^multipart\/form-data;\s*boundary=/i);
    expect(autoApplyResult.status).toBe('awaiting_approval');
    expect(autoApplyResult.review).not.toBeNull();
    expect(autoApplyResult.review?.attachments).toEqual(expect.arrayContaining([
      expect.objectContaining({
        files: expect.arrayContaining([
          expect.objectContaining({
            name: 'morgan-lee-lifecycle-resume.pdf',
            evidenceSource: 'maxer_upload_verified'
          })
        ])
      })
    ]));
    const autoApplyQueue = getActiveApplicationSessionItemForApplication(autoApplyApplication.id);
    expect(autoApplyQueue).toMatchObject({
      status: 'awaiting_approval',
      sessionId: autoApplyResult.sessionId,
      itemId: autoApplyResult.itemId
    });

    // Obtain a fresh review-bound, one-time approval token through the production API.
    const managedSubmissionRoutePath =
      '/api/application-sessions/' + autoApplyResult.sessionId +
      '/items/' + autoApplyResult.itemId + '/submission';
    const managedRouteParams = { id: autoApplyResult.sessionId, itemId: autoApplyResult.itemId };
    // Invoke the production RequestHandler in-process so it observes the active
    // Playwright browser session owned by this E2E worker (the app webServer is a
    // separate Node process and cannot share browser-session memory).
    const managedPreviewResponse = await getSubmissionPreviewRoute(createInProcessRouteEvent(
      'GET',
      managedSubmissionRoutePath,
      managedRouteParams
    ));
    expect(managedPreviewResponse.status).toBe(200);
    const managedPreviewResponseBody = await managedPreviewResponse.json() as {
      preview: {
        canSubmit: boolean;
        requiresManualReview: boolean;
        manualReviewFields: string[];
        requiresApiSubmissionConfirmation: boolean;
        reviewHash: string;
        approvalToken: string | null;
        review: { submissionPayloadGate: { transport: string | null; fingerprint: string | null } } | null;
        reasons: string[];
      };
    };
    const managedPreview = managedPreviewResponseBody.preview;
    expect(managedPreview.canSubmit, managedPreview.reasons.join(' ')).toBe(true);
    expect(managedPreview.requiresManualReview).toBe(true);
    expect(managedPreview.manualReviewFields).toContain('Why are you interested in this role?');
    expect(managedPreview.approvalToken).toMatch(/^[A-Za-z0-9_-]{40,64}$/);
    expect(managedPreview.requiresApiSubmissionConfirmation).toBe(false);
    expect(managedPreview.review?.submissionPayloadGate.transport).toBe('native_form');
    expect(managedPreview.review?.submissionPayloadGate.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const approvalToken = managedPreview.approvalToken;
    if (!approvalToken) throw new Error('The synthetic employer review did not issue a submission approval token.');

    // This request uses the production browser click and payload gate. The test-only
    // fixture can answer it only after the outgoing payload matches the reviewed form.
    const managedSubmitBody = {
      action: 'approve_and_submit',
      reviewHash: managedPreview.reviewHash,
      approvalToken,
      confirmed: true,
      manualReviewConfirmed: true
    };
    const managedSubmitResponse = await postSubmissionApprovalRoute(createInProcessRouteEvent(
      'POST',
      managedSubmissionRoutePath,
      managedRouteParams,
      managedSubmitBody
    ));
    expect(managedSubmitResponse.status).toBe(200);
    expect(await managedSubmitResponse.json()).toMatchObject({
      ok: true,
      result: { status: 'uncertain', confirmed: false }
    });
    expect(managedSubmissionCount).toBe(1);
    expect(managedSubmissionBody.byteLength).toBeGreaterThan(0);
    const submittedMultipartBody = managedSubmissionBody.toString('latin1');
    expect(submittedMultipartBody).toContain('name="resume"');
    expect(submittedMultipartBody).toContain('lever-resume-attachment-12345');
    expect(submittedMultipartBody).not.toContain('morgan-lee-lifecycle-resume.pdf');
    expect(submittedMultipartBody).toContain('name="roleMotivation"');
    expect(submittedMultipartBody).toContain(
      'I have reviewed this synthetic employer response and will confirm its contents before submission.'
    );

    const persistedSubmission = getDatabase().sqlite.prepare(
      'SELECT status, error FROM application_submission_runs WHERE application_id = ? ORDER BY created_at DESC LIMIT 1'
    ).get(autoApplyApplication.id) as { status: string; error: string | null } | undefined;
    expect(persistedSubmission?.status).toBe('uncertain');
    expect(persistedSubmission?.error).toMatch(/not live-verified|verify directly/i);
    const persistedItem = getDatabase().sqlite.prepare(
      'SELECT status FROM application_session_items WHERE id = ?'
    ).get(autoApplyResult.itemId) as { status: string } | undefined;
    expect(persistedItem?.status).toBe('needs_user');
    const persistedSession = getDatabase().sqlite.prepare(
      'SELECT status, pause_reason_code AS pauseReasonCode FROM application_sessions WHERE id = ?'
    ).get(autoApplyResult.sessionId) as { status: string; pauseReasonCode: string | null } | undefined;
    expect(persistedSession).toEqual({ status: 'paused', pauseReasonCode: 'uncertain_submission' });

    // A replay after an uncertain outcome must not release a second employer request.
    const replay = await postSubmissionApprovalRoute(createInProcessRouteEvent(
      'POST',
      managedSubmissionRoutePath,
      managedRouteParams,
      managedSubmitBody
    ));
    expect(replay.status).toBe(409);
    expect(managedSubmissionCount).toBe(1);
  } finally {
    await stopApplicationBrowserAssistance(autoApplyApplication.id).catch(() => false);
    releaseBrowserDriver();
  }
});
