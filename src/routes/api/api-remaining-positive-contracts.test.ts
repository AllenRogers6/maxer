import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { createVault, lockVault } from '#lib/server/vault.js';
import { addManualJob, addSource, createApplication } from '#lib/server/jobs.js';
import { createUserPlugin } from '#lib/server/plugins.js';
import { createPluginPackage } from '#lib/server/plugin-packages.js';

import { GET as getAccounts } from './accounts/+server.js';
import { GET as getAnalytics } from './analytics/+server.js';
import { GET as getApplicationAdapters } from './application-adapters/+server.js';
import { GET as getApplicationSessions } from './application-sessions/+server.js';
import { GET as getSubmissionPreview } from './application-sessions/[id]/items/[itemId]/submission/+server.js';
import { GET as getWorkflowPreferences } from './application-workflow/preferences/+server.js';
import { GET as getApplications } from './applications/+server.js';
import { GET as getAnswerDrafts } from './applications/[id]/answers/+server.js';
import { POST as autofillReviewedAnswers } from './applications/[id]/answers/autofill/+server.js';
import { DELETE as deleteBrowserAssistance } from './applications/[id]/browser-assistance/+server.js';
import { POST as autofillBrowserProfile } from './applications/[id]/browser-assistance/autofill/+server.js';
import { GET as getBrowserQuestions } from './applications/[id]/browser-assistance/questions/+server.js';
import { GET as getBrowserReview } from './applications/[id]/browser-assistance/review/+server.js';
import { POST as saveBrowserUrl } from './applications/[id]/browser-assistance/url/+server.js';
import { GET as getAuthStatus } from './auth/status/+server.js';
import { GET as getCareerLearningResources } from './career-learning-resources/+server.js';
import { GET as getCoverLetters } from './cover-letters/+server.js';
import { GET as getCustomBoards } from './custom-boards/+server.js';
import { POST as saveExtensionJob } from './extension/jobs/+server.js';
import { POST as importJob } from './jobs/import/+server.js';
import { POST as importBulkJobs } from './jobs/import/bulk/+server.js';
import { GET as getNotifications } from './notifications/+server.js';
import { DELETE as deletePlugin } from './plugins/[id]/+server.js';
import { POST as inspectPluginPackage } from './plugins/inspect/+server.js';
import { GET as getProfile } from './profile/+server.js';
import { GET as getProgress } from './progress/+server.js';
import { POST as recordRecommendationEvents } from './recommendations/events/+server.js';
import { GET as getResumeBuilderDesigns } from './resume-builder/designs/+server.js';
import { GET as getResumeBuilderDocuments } from './resume-builder/documents/+server.js';
import { POST as uploadResume } from './resumes/+server.js';
import { DELETE as deleteSource } from './sources/[id]/+server.js';
import { POST as approveSourcePolicies } from './sources/policies/bulk/+server.js';
import { GET as getVault } from './vault/+server.js';

const routeMocks = vi.hoisted(() => ({
  autofillReviewedAnswers: vi.fn<typeof import('#lib/server/browser-assistance.js').fillReviewedApplicationAnswers>(),
  stopBrowser: vi.fn<typeof import('#lib/server/browser-assistance.js').stopApplicationBrowserAssistance>(),
  autofillProfile: vi.fn<typeof import('#lib/server/browser-assistance.js').autofillConfirmedProfile>(),
  browserQuestions: vi.fn<typeof import('#lib/server/browser-assistance.js').getApplicationBrowserQuestions>(),
  browserReview: vi.fn<typeof import('#lib/server/browser-assistance.js').getBrowserFinalApplicationReview>(),
  saveBrowserUrl: vi.fn<typeof import('#lib/server/browser-assistance.js').setApplicationBrowserAssistanceUrl>(),
  submissionPreview: vi.fn<typeof import('#lib/server/application-submissions.js').getApplicationSubmissionPreview>(),
  authenticateExtension: vi.fn<typeof import('#lib/server/browser-extension-connections.js').authenticateBrowserExtension>(),
  importJobPosting: vi.fn<typeof import('#lib/server/public-pages.js').importJobPostingFromUrl>()
}));

vi.mock('#lib/server/browser-assistance.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/browser-assistance.js')>();
  return {
    ...actual,
    fillReviewedApplicationAnswers: routeMocks.autofillReviewedAnswers,
    stopApplicationBrowserAssistance: routeMocks.stopBrowser,
    autofillConfirmedProfile: routeMocks.autofillProfile,
    getApplicationBrowserQuestions: routeMocks.browserQuestions,
    getBrowserFinalApplicationReview: routeMocks.browserReview,
    setApplicationBrowserAssistanceUrl: routeMocks.saveBrowserUrl
  };
});

vi.mock('#lib/server/application-submissions.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/application-submissions.js')>();
  return { ...actual, getApplicationSubmissionPreview: routeMocks.submissionPreview };
});

vi.mock('#lib/server/browser-extension-connections.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/browser-extension-connections.js')>();
  return { ...actual, authenticateBrowserExtension: routeMocks.authenticateExtension };
});

vi.mock('#lib/server/public-pages.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/public-pages.js')>();
  return { ...actual, importJobPostingFromUrl: routeMocks.importJobPosting };
});

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(
  method: string,
  path: string,
  body?: unknown,
  params: Record<string, string> = {},
  headers: Record<string, string> = {}
): never {
  const url = new URL(path, 'http://127.0.0.1');
  const hasBody = body !== undefined;
  const request = new Request(url, {
    method,
    headers: {
      ...(hasBody ? { 'content-type': 'application/json' } : {}),
      ...headers
    },
    ...(hasBody ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {})
  });
  return {
    locals: { ownerId: 1, requestId: 'api-remaining-positive-contract-test' },
    params,
    url,
    request
  } as never;
}

function multipartEvent(path: string, form: FormData): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    locals: { ownerId: 1, requestId: 'api-remaining-positive-contract-test' },
    params: {},
    url,
    request: new Request(url, { method: 'POST', body: form })
  } as never;
}

function makePdf(): Buffer {
  const newline = String.fromCharCode(10);
  const stream = 'BT /F1 12 Tf 72 740 Td (API Contract User) Tj 0 -18 Td (Minneapolis MN) Tj 0 -18 Td (api-contract@example.test) Tj 0 -18 Td (Support Technician) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>' + newline + 'stream' + newline + stream + newline + 'endstream'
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

beforeAll(async () => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-api-remaining-contracts-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const database = getDatabase().sqlite;
  const now = new Date().toISOString();
  database.prepare('INSERT OR IGNORE INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)').run('api-remaining-owner-hash', now);
  database.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
  database.prepare('INSERT OR IGNORE INTO onet_occupations (code, title, description) VALUES (?, ?, ?)')
    .run('15-1252.00', 'Software Developers', 'Develop, test, and maintain software applications.');
  await createVault('Maxer isolated API contract vault password');
});

beforeEach(() => {
  routeMocks.autofillReviewedAnswers.mockReset().mockResolvedValue({ filled: [], skipped: [] });
  routeMocks.stopBrowser.mockReset().mockResolvedValue(true);
  routeMocks.autofillProfile.mockReset().mockResolvedValue({ filled: 0, skipped: 0 });
  routeMocks.browserQuestions.mockReset().mockResolvedValue([]);
  routeMocks.browserReview.mockReset().mockResolvedValue({ fields: [], attachments: [], submitControlCount: 0 });
  routeMocks.saveBrowserUrl.mockReset().mockImplementation((_id: string, url: string) => url);
  routeMocks.submissionPreview.mockReset().mockResolvedValue({ canSubmit: false, reasons: ['Manual submission is required.'] });
  routeMocks.authenticateExtension.mockReset().mockReturnValue({ permissions: ['jobs:write'] });
  routeMocks.importJobPosting.mockReset().mockResolvedValue({
    title: 'Imported API contract support role',
    employerName: 'Synthetic Import Employer',
    locationText: 'Minneapolis, MN',
    descriptionText: 'Provide customer support and document resolutions.',
    sourceUrl: 'https://jobs.example.test/imported-api-contract-role'
  });
});

afterAll(async () => {
  await lockVault();
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
});

describe('remaining positive API handler contracts', () => {
  it('successfully reads authenticated account, analytics, adapter, session, workflow, application, and answer resources', async () => {
    const job = addManualJob({
      title: 'API contract application record',
      employerName: 'Synthetic API Contract Employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.test/api-contract-application',
      descriptionText: 'Provide customer support, troubleshoot software, and document verified resolutions.'
    });
    const application = createApplication(job.id);

    for (const [name, response] of [
      ['accounts GET', await getAccounts(event('GET', '/api/accounts'))],
      ['analytics GET', await getAnalytics(event('GET', '/api/analytics'))],
      ['application adapters GET', await getApplicationAdapters(event('GET', '/api/application-adapters'))],
      ['application sessions GET', await getApplicationSessions(event('GET', '/api/application-sessions'))],
      ['workflow preferences GET', await getWorkflowPreferences(event('GET', '/api/application-workflow/preferences'))],
      ['applications GET', await getApplications(event('GET', '/api/applications'))],
      ['application answer drafts GET', await getAnswerDrafts(event(
        'GET', '/api/applications/' + application.id + '/answers', undefined, { id: application.id }
      ))]
    ] as Array<[string, Response]>) {
      expect({ name, status: response.status }).toEqual({ name, status: 200 });
    }
  });

  it('successfully invokes reviewed-answer, browser assistance, URL, question, review, and submission handlers', async () => {
    const job = addManualJob({
      title: 'API contract browser assistance role',
      employerName: 'Synthetic Browser Employer',
      locationText: 'Remote · US',
      url: 'https://jobs.example.test/api-contract-browser-role'
    });
    const application = createApplication(job.id);
    const id = application.id;
    const params = { id };

    const answers = await autofillReviewedAnswers(event('POST', '/api/applications/' + id + '/answers/autofill', {
      questionKeys: ['question-0123456789abcdefabcd-1'],
      approveThisApplication: true
    }, params));
    expect(answers.status).toBe(200);
    expect(routeMocks.autofillReviewedAnswers).toHaveBeenCalledWith(id, ['question-0123456789abcdefabcd-1']);

    const stopped = await deleteBrowserAssistance(event('DELETE', '/api/applications/' + id + '/browser-assistance', undefined, params));
    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toEqual({ stopped: true });

    const autofilled = await autofillBrowserProfile(event('POST', '/api/applications/' + id + '/browser-assistance/autofill', {}, params));
    expect(autofilled.status).toBe(200);

    const questions = await getBrowserQuestions(event('GET', '/api/applications/' + id + '/browser-assistance/questions', undefined, params));
    expect(questions.status).toBe(200);
    expect(await questions.json()).toEqual({ questions: [] });

    const review = await getBrowserReview(event('GET', '/api/applications/' + id + '/browser-assistance/review', undefined, params));
    expect(review.status).toBe(200);
    expect(await review.json()).toMatchObject({ review: { fields: [], attachments: [] } });

    const url = 'https://jobs.example.test/application';
    const savedUrl = await saveBrowserUrl(event('POST', '/api/applications/' + id + '/browser-assistance/url', { url }, params));
    expect(savedUrl.status).toBe(200);
    expect(await savedUrl.json()).toEqual({ ok: true, url });

    const preview = await getSubmissionPreview(event(
      'GET',
      '/api/application-sessions/synthetic-session/items/synthetic-item/submission',
      undefined,
      { id: 'synthetic-session', itemId: 'synthetic-item' }
    ));
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ preview: { canSubmit: false } });
  });

  it('successfully reads public/authenticated learning, document, board, profile, progress, notification, and vault resources', async () => {
    const reads = [
      ['auth status GET', await getAuthStatus(event('GET', '/api/auth/status'))],
      ['career learning resources GET', await getCareerLearningResources(event(
        'GET', '/api/career-learning-resources?occupationCode=15-1252.00'
      ))],
      ['cover letters GET', await getCoverLetters(event('GET', '/api/cover-letters'))],
      ['custom boards GET', await getCustomBoards(event('GET', '/api/custom-boards'))],
      ['notifications GET', await getNotifications(event('GET', '/api/notifications'))],
      ['profile GET', await getProfile(event('GET', '/api/profile'))],
      ['progress GET', await getProgress(event('GET', '/api/progress'))],
      ['resume builder designs GET', await getResumeBuilderDesigns(event('GET', '/api/resume-builder/designs?studioKind=resume'))],
      ['resume builder documents GET', await getResumeBuilderDocuments(event('GET', '/api/resume-builder/documents?studioKind=resume'))],
      ['vault GET', await getVault(event('GET', '/api/vault'))]
    ] as Array<[string, Response]>;
    for (const [name, response] of reads) {
      expect({ name, status: response.status }).toEqual({ name, status: 200 });
    }
  });

  it('successfully imports extension and manual jobs, records recommendation events, and bulk-imports CSV jobs', async () => {
    const extensionJob = await saveExtensionJob(event('POST', '/api/extension/jobs', {
      job: {
        url: 'https://jobs.example.test/extension-contract-job',
        title: 'Extension API contract role',
        employerName: 'Synthetic Extension Employer',
        locationText: 'Minneapolis, MN',
        descriptionText: 'Save this reviewed posting from the browser extension.'
      }
    }, {}, { authorization: 'Bearer api-contract-extension-token' }));
    expect(extensionJob.status).toBe(201);
    const extensionPayload = await extensionJob.json() as { job: { id: string } };

    const imported = await importJob(event('POST', '/api/jobs/import', {
      url: 'https://jobs.example.test/import-api-contract-job',
      employerName: 'Synthetic Import Employer'
    }));
    expect(imported.status).toBe(201);

    const bulk = await importBulkJobs(event('POST', '/api/jobs/import/bulk', {
      format: 'csv',
      content: 'title,employer,location,url\nCSV Imported Support Associate,Synthetic CSV Employer,Minneapolis MN,https://jobs.example.test/csv-api-contract-job'
    }));
    expect(bulk.status).toBe(201);
    expect(await bulk.json()).toMatchObject({ ok: true, imported: 1, rejected: 0 });

    const eventResponse = await recordRecommendationEvents(event('POST', '/api/recommendations/events', {
      events: [{
        jobId: extensionPayload.job.id,
        eventType: 'impression',
        section: 'api-contract-test',
        position: 1,
        recommendationScore: 80
      }]
    }));
    expect(eventResponse.status).toBe(202);
    expect(await eventResponse.json()).toEqual({ ok: true });
  });

  it('successfully deletes an installed plugin and source and inspects a valid plugin package', async () => {
    const plugin = createUserPlugin({
      name: 'API Contract Plugin',
      version: '1.0.0',
      description: 'Temporary plugin fixture for the route contract test.',
      rules: { matchTerms: [], excludeTerms: [], scoreAdjustment: 0, badge: '', categorySlugs: [] }
    });
    const removedPlugin = await deletePlugin(event('DELETE', '/api/plugins/' + plugin.id, undefined, { id: plugin.id }));
    expect(removedPlugin.status).toBe(200);
    expect(await removedPlugin.json()).toEqual({ ok: true });

    const source = addSource({
      kind: 'greenhouse',
      displayName: 'API Contract Source',
      identifier: 'api-contract-source-' + randomUUID().slice(0, 8)
    });
    const removedSource = await deleteSource(event('DELETE', '/api/sources/' + source.id, undefined, { id: source.id }));
    expect(removedSource.status).toBe(200);
    expect(await removedSource.json()).toEqual({ ok: true });

    const pluginArchive = createPluginPackage({
      manifest: {
        manifestVersion: 1,
        name: 'API Contract Package',
        version: '1.0.0',
        description: 'A valid package used to exercise the inspection handler.',
        entryPoint: 'plugin.js',
        permissions: ['jobs.read'],
        rules: { matchTerms: [], excludeTerms: [], scoreAdjustment: 0, badge: '', categorySlugs: [] }
      },
      sourceCode: 'void 0;'
    });
    const form = new FormData();
    form.set('package', new File([new Uint8Array(pluginArchive)], 'api-contract.maxer-plugin', {
      type: 'application/octet-stream'
    }));
    const inspected = await inspectPluginPackage(multipartEvent('/api/plugins/inspect', form));
    expect(inspected.status).toBe(200);
    expect(await inspected.json()).toMatchObject({
      manifest: { name: 'API Contract Package' },
      compatibility: { compatible: true }
    });
  });

  it('successfully uploads a PDF resume and approves a source policy after explicit owner review', async () => {
    const form = new FormData();
    form.set('file', new File([new Uint8Array(makePdf())], 'api-contract-resume.pdf', { type: 'application/pdf' }));
    const resume = await uploadResume(multipartEvent('/api/resumes', form));
    expect(resume.status).toBe(201);
    expect(await resume.json()).toMatchObject({
      resume: { filename: 'api-contract-resume.pdf', contentType: 'application/pdf' }
    });

    const source = addSource({
      kind: 'greenhouse',
      displayName: 'API Contract Reviewed Source',
      identifier: 'api-contract-reviewed-' + randomUUID().slice(0, 8)
    });
    const approval = await approveSourcePolicies(event('POST', '/api/sources/policies/bulk', {
      confirmOwnerReview: true,
      entries: [{
        sourceId: source.id,
        evidenceUrl: 'https://example.org/api-contract-permission-evidence',
        termsUrl: 'https://example.org/api-contract-terms',
        permissionBasis: 'written_authorization',
        reviewNotes: 'Synthetic evidence fixture for a successful route contract test.',
        approvalDays: 30,
        requestsPerMinute: 5,
        maxPages: 1
      }]
    }));
    expect(approval.status).toBe(200);
    expect(await approval.json()).toMatchObject({ ok: true, approved: 1, failed: [] });
  });
});
