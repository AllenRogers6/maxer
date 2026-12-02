import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addManualJob } from '#lib/server/jobs.js';
import { BROWSER_EXTENSION_PERMISSIONS } from '#lib/server/browser-extension-connections.js';
import { SOURCE_JOB_CAPABILITIES } from '#lib/server/source-adapter.js';

import { GET as listApplications, POST as createApplication } from './applications/+server.js';
import { GET as getApplicationPreparation, PATCH as patchApplicationPreparation } from './applications/[id]/preparation/+server.js';
import { GET as getApplicationReview, POST as postApplicationReview } from './applications/[id]/review/+server.js';
import { POST as postApplicationAnswer } from './applications/[id]/answers/+server.js';
import { PATCH as updateApplication } from './applications/[id]/+server.js';
import { PUT as saveInterviewPreparation } from './applications/[id]/interview-preparation/+server.js';
import { PUT as saveOfferEvaluation } from './applications/[id]/offer-evaluation/+server.js';
import { GET as listExtensionConnections, POST as createExtensionConnection } from './extension/connections/+server.js';
import { DELETE as revokeExtensionConnection } from './extension/connections/[id]/+server.js';
import { GET as getRecommendationAnalytics } from './recommendations/analytics/+server.js';
import { POST as rerankRecommendations } from './recommendations/rerank/+server.js';
import { GET as getSemanticRecommendations, POST as postSemanticRecommendations } from './recommendations/semantic/+server.js';
import { POST as resetRecommendationSignals } from './recommendations/signals/reset/+server.js';
import { POST as createSource, GET as listSources } from './sources/+server.js';
import { PATCH as patchSource } from './sources/[id]/+server.js';
import { GET as getSourceHistory } from './sources/[id]/history/+server.js';
import { GET as getSourcePolicy, PUT as putSourceAccessPolicy } from './sources/[id]/policy/+server.js';
import { GET as getSourceDefaults, PUT as putSourceDefaults } from './sources/policy-defaults/+server.js';
import { POST as setupLocalAi } from './local-ai/setup/+server.js';
import { POST as installCommunityModel } from './local-ai/community/+server.js';
import { POST as searchLocalAiModels } from './local-ai/search/+server.js';
import { POST as discoverCareerResources } from './career-learning-resources/discover/+server.js';
import { POST as setCareerRecommendationPreference } from './career-learning-resources/recommendations/+server.js';
import { POST as testPublicPageSource } from './sources/[id]/test/+server.js';
import { PUT as putSourcePermissions } from './sources/[id]/permissions/+server.js';
import { GET as getLocalAiDiscovery, POST as postLocalAiDiscovery } from './local-ai/discover/+server.js';
import { POST as testLocalAi } from './local-ai/test/+server.js';
import { POST as installLocalAi } from './local-ai/install/+server.js';
import { GET as getLocalAiSettingsOverview, PATCH as patchLocalAiSettings, POST as startLocalAiModelInstall } from './local-ai/+server.js';
import { POST as benchmarkSemanticRecommendations } from './recommendations/semantic/benchmark/+server.js';
import { POST as exportResumeBuilderDocument } from './resume-builder/+server.js';
import { POST as postResumeBuilderAiRewrite } from './resume-builder/ai-rewrite/+server.js';
import { POST as postGuestSession } from './auth/guest/+server.js';
import { GET as getWorkflowDesktopStatus } from './application-workflow/desktop-status/+server.js';
import { POST as postSourceBulkUpdate } from './sources/bulk/+server.js';
import { POST as postExtensionBulkImport } from './extension/jobs/import/bulk/+server.js';
import { DELETE as deleteManagedLocalAi } from './local-ai/managed/+server.js';
import { POST as postApplicationAttachments } from './applications/[id]/browser-assistance/attachments/+server.js';

const answerBoundary = vi.hoisted(() => ({ questions: vi.fn<typeof import('#lib/server/application-automation.js').getApplicationBrowserQuestions>(), save: vi.fn<typeof import('#lib/server/application-automation.js').saveApplicationAnswerDraft>() }));

const boundaries = vi.hoisted(() => ({
  rerank: vi.fn<typeof import('#lib/server/local-ai-reranker.js').rerankTopJobsLocally>(),
  searchModels: vi.fn<typeof import('#lib/server/local-ai.js').searchHuggingFaceModels>(),
  discoverResources: vi.fn<typeof import('#lib/server/career-resource-discovery.js').discoverCareerLearningResources>(),
  discoverLocalAiFiles: vi.fn<typeof import('#lib/server/local-ai.js').discoverLocalAiFiles>(),
  adoptLocalAiFiles: vi.fn<typeof import('#lib/server/local-ai.js').adoptLocalAiFiles>(),
  testLocalAi: vi.fn<typeof import('#lib/server/local-ai.js').testLocalAi>(),
  startLocalAiInstall: vi.fn<typeof import('#lib/server/local-ai.js').startLocalAiInstall>(),
  startCommunityModelInstall: vi.fn<typeof import('#lib/server/local-ai.js').startCommunityModelInstall>(),
  collectPublicPageJobs: vi.fn<typeof import('#lib/server/public-pages.js').collectPublicPageJobs>(),
  benchmarkEmbeddings: vi.fn<typeof import('#lib/server/recommendation-embeddings.js').benchmarkRecommendationVectorStrategies>(),
  installRecommendationSemanticAssets: vi.fn<typeof import('#lib/server/recommendation-embeddings.js').installRecommendationSemanticAssets>(),
  testRecommendationEmbedding: vi.fn<typeof import('#lib/server/recommendation-embeddings.js').testRecommendationEmbedding>(),
  attachSelectedDocuments: vi.fn<typeof import('#lib/server/browser-assistance.js').attachSelectedApplicationDocuments>(),
  removeManagedLocalAiFiles: vi.fn<typeof import('#lib/server/local-ai.js').removeManagedLocalAiFiles>(),
  getLocalAiOverview: vi.fn<typeof import('#lib/server/local-ai.js').getLocalAiOverview>(),
  rewriteResumeSection: vi.fn<typeof import('#lib/server/ai-document-assistance.js').rewriteResumeBuilderSection>()
}));

vi.mock('#lib/server/local-ai-reranker.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/local-ai-reranker.js')>();
  return { ...actual, rerankTopJobsLocally: boundaries.rerank };
});
vi.mock('#lib/server/application-automation.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/application-automation.js')>();
  return {
    ...actual,
    getApplicationBrowserQuestions: answerBoundary.questions,
    saveApplicationAnswerDraft: answerBoundary.save
  };
});
vi.mock('#lib/server/browser-assistance.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/browser-assistance.js')>();
  return {
    ...actual,
    getApplicationBrowserQuestions: answerBoundary.questions,
    attachSelectedApplicationDocuments: boundaries.attachSelectedDocuments
  };
});
vi.mock('#lib/server/local-ai.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/local-ai.js')>();
  return {
    ...actual,
    searchHuggingFaceModels: boundaries.searchModels,
    discoverLocalAiFiles: boundaries.discoverLocalAiFiles,
    adoptLocalAiFiles: boundaries.adoptLocalAiFiles,
    testLocalAi: boundaries.testLocalAi,
    startLocalAiInstall: boundaries.startLocalAiInstall,
    startCommunityModelInstall: boundaries.startCommunityModelInstall,
    removeManagedLocalAiFiles: boundaries.removeManagedLocalAiFiles,
    getLocalAiOverview: boundaries.getLocalAiOverview
  };
});
vi.mock('#lib/server/public-pages.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/public-pages.js')>();
  return { ...actual, collectPublicPageJobs: boundaries.collectPublicPageJobs };
});
vi.mock('#lib/server/recommendation-embeddings.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/recommendation-embeddings.js')>();
  return {
    ...actual,
    benchmarkRecommendationVectorStrategies: boundaries.benchmarkEmbeddings,
    installRecommendationSemanticAssets: boundaries.installRecommendationSemanticAssets,
    testRecommendationEmbedding: boundaries.testRecommendationEmbedding
  };
});
vi.mock('#lib/server/career-resource-discovery.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/career-resource-discovery.js')>();
  return { ...actual, discoverCareerLearningResources: boundaries.discoverResources };
});
vi.mock('#lib/server/ai-document-assistance.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/ai-document-assistance.js')>();
  return { ...actual, rewriteResumeBuilderSection: boundaries.rewriteResumeSection };
});
vi.mock('#lib/server/resumes.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/resumes.js')>();
  return {
    ...actual,
    getConfirmedResumeProfile: () => ({
      fullName: 'API Specialized Contract User',
      email: 'specialized@example.test',
      phone: '6125550100',
      location: 'Minneapolis, MN',
      summary: 'Troubleshoot software issues and document verified resolutions.',
      skills: 'Troubleshooting, SQL, testing, documentation',
      experience: 'Reproduced issues, tested fixes, and documented outcomes.',
      education: 'Associate degree coursework',
      certifications: '',
      projects: 'Built a local-first job tracker.',
      volunteerExperience: '',
      awards: '',
      languages: ''
    })
  };
});

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, body?: unknown, params: Record<string, string> = {}, ownerId = 1): never {
  const url = new URL(path, 'http://127.0.0.1');
  const hasBody = body !== undefined;
  const request = new Request(url, {
    method,
    ...(hasBody ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
  });
  return {
    locals: { ownerId, requestId: 'api-specialized-positive-contract-test' },
    params,
    url,
    request
  } as never;
}

function assertSuccessful(response: Response, label: string): void {
  expect(response.status).toBeGreaterThanOrEqual(200);
  expect(response.status).toBeLessThan(300);
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-api-specialized-contracts-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const database = getDatabase().sqlite;
  const now = new Date().toISOString();
  database.prepare('INSERT OR IGNORE INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)').run('api-specialized-owner-hash', now);
  database.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
  database.prepare('INSERT OR IGNORE INTO onet_occupations (code, title, description) VALUES (?, ?, ?)')
    .run('15-1252.00', 'Software Developers', 'Develop and maintain software applications.');
});

beforeEach(() => {
  answerBoundary.questions.mockReset();
  answerBoundary.questions.mockResolvedValue([{
    id: 'screening-question-123',
    prompt: 'Which troubleshooting tools have you used?'
  }]);
  answerBoundary.save.mockReset();
  boundaries.rerank.mockReset();
  boundaries.rerank.mockResolvedValue({
    orderedIds: ['synthetic-rerank-job'],
    model: 'synthetic-reranker',
    rerankedCount: 1,
    source: 'local-model'
  });
  boundaries.searchModels.mockReset();
  boundaries.searchModels.mockResolvedValue({
    models: [{
      id: 'synthetic-org/nomic-embed-text-gguf',
      url: 'https://huggingface.co/synthetic-org/nomic-embed-text-gguf',
      description: 'Synthetic model discovery fixture.',
      license: 'apache-2.0',
      downloads: 1000,
      likes: 10,
      lastModified: '2026-11-29T00:00:00.000Z',
      tags: ['gguf', 'feature-extraction'],
      abliterated: false
    }],
    nextCursor: null
  });
  boundaries.discoverResources.mockReset();
  boundaries.discoverResources.mockResolvedValue({
    careerTitle: 'Software Developers',
    provider: 'tavily',
    aiProvider: 'Synthetic local AI fixture',
    resources: [{
      title: 'Synthetic software engineering guide',
      url: 'https://learning.example.org/software-engineering',
      content: 'A synthetic resource used by the API contract test.'
    }]
  });
  boundaries.discoverLocalAiFiles.mockReset();
  boundaries.discoverLocalAiFiles.mockReturnValue({
    runtimes: [{
      path: '/tmp/synthetic-llama-server',
      filename: 'llama-server',
      sizeBytes: 1024
    }],
    models: [{
      path: '/tmp/nomic-embed-text-v1.5.Q4_K_M.gguf',
      filename: 'nomic-embed-text-v1.5.Q4_K_M.gguf',
      sizeBytes: 85 * 1024 * 1024
    }]
  });
  boundaries.adoptLocalAiFiles.mockReset();
  boundaries.adoptLocalAiFiles.mockResolvedValue({ ok: true, adopted: ['runtime', 'model'] });
  boundaries.testLocalAi.mockReset();
  boundaries.testLocalAi.mockResolvedValue({ ok: true, model: 'synthetic-local-model', latencyMs: 2 });
  boundaries.startCommunityModelInstall.mockReset();
  boundaries.startCommunityModelInstall.mockResolvedValue({ id: 'synthetic-community-install', status: 'running' });
  boundaries.startLocalAiInstall.mockReset();
  boundaries.startLocalAiInstall.mockResolvedValue({
    id: 'synthetic-local-ai-install',
    kind: 'recommended',
    status: 'running',
    phase: 'starting',
    message: 'Synthetic install started.',
    modelId: 'qwen35-general-4b',
    downloadedBytes: 0,
    totalBytes: null,
    error: null,
    startedAt: '2026-11-30T00:00:00.000Z',
    completedAt: null
  });
  boundaries.collectPublicPageJobs.mockReset();
  boundaries.collectPublicPageJobs.mockResolvedValue({
    jobs: [{
      title: 'Synthetic public-page support role',
      employerName: 'Synthetic Public Page Employer',
      locationText: 'Remote · US',
      postedAt: null,
      sourceUrl: 'https://careers.example.org/jobs/support'
    }],
    discoveredBoards: [],
    pagesFetched: 1,
    requestLimitReached: false,
    pageLimitReached: false,
    timeLimitReached: false
  });
  boundaries.benchmarkEmbeddings.mockReset();
  boundaries.benchmarkEmbeddings.mockResolvedValue({
    ready: false,
    reason: 'A live embedding runtime is not configured in this isolated API test.',
    rows: []
  });
  boundaries.installRecommendationSemanticAssets.mockReset();
  boundaries.installRecommendationSemanticAssets.mockResolvedValue({
    modelPath: '/tmp/nomic-embed-text-v1.5.Q4_K_M.gguf',
    modelId: 'nomic-embed-text-v1.5'
  });
  boundaries.testRecommendationEmbedding.mockReset();
  boundaries.testRecommendationEmbedding.mockResolvedValue({ ok: true, dimensions: 768, elapsedMs: 3 });
  boundaries.attachSelectedDocuments.mockReset();
  boundaries.attachSelectedDocuments.mockResolvedValue({ ok: true, attached: 1, skipped: 0 });
  boundaries.removeManagedLocalAiFiles.mockReset();
  boundaries.getLocalAiOverview.mockReset();
  boundaries.getLocalAiOverview.mockResolvedValue({ ready: false, runtime: null, models: [] });
  boundaries.rewriteResumeSection.mockReset();
  boundaries.rewriteResumeSection.mockResolvedValue({
    content: 'Troubleshoot software systems, verify fixes, and document clear resolutions.',
    provider: 'synthetic-local-ai'
  });
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application lifecycle routes', () => {
  it('creates and lists an application, updates its preparation state, and saves interview and offer data', async () => {
    const job = addManualJob({
      title: 'API specialized lifecycle support engineer',
      employerName: 'Synthetic Application Lifecycle Employer',
      locationText: 'Remote · US',
      url: 'https://jobs.lever.co/api-specialized-contract/support-engineer',
      descriptionText: 'Troubleshoot software, reproduce defects, test fixes, and document resolutions.'
    });

    const created = await createApplication(event('POST', '/api/applications', { jobId: job.id }));
    expect(created.status).toBe(201);
    const application = await created.json() as { id: string; existing: boolean };
    expect(application).toMatchObject({ existing: false });
    expect(application.id).toMatch(/^[0-9a-f-]{36}$/i);
    const persistedApplication = getDatabase().sqlite.prepare(
      'SELECT job_posting_id AS jobId FROM applications WHERE id = ?'
    ).get(application.id) as { jobId: string } | undefined;
    expect(persistedApplication?.jobId).toBe(job.id);

    const listed = await listApplications(event('GET', '/api/applications'));
    assertSuccessful(listed, 'applications GET');
    expect((await listed.json() as { applications: Array<{ id: string }> }).applications)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: application.id })]));

    const attachments = await postApplicationAttachments(event(
      'POST',
      '/api/applications/' + application.id + '/browser-assistance/attachments',
      undefined,
      { id: application.id }
    ));
    assertSuccessful(attachments, 'application attachments POST');
    expect(await attachments.json()).toMatchObject({ ok: true, attached: 1 });
    expect(boundaries.attachSelectedDocuments).toHaveBeenCalledWith(application.id);

    const checklist = {
      jobDetailsVerified: true,
      applicationUrlVerified: true,
      contactDetailsVerified: true,
      resumeAccuracyVerified: true,
      qualificationsVerified: true,
      tailoredResumeReviewed: true,
      coverLetterReviewedOrNotRequired: true,
      attachmentsPrepared: true,
      screeningAnswersVerified: true,
      employerInstructionsReviewed: true
    };
    assertSuccessful(await updateApplication(event('PATCH', '/api/applications/' + application.id, {
      status: 'preparing',
      followUpAt: new Date(Date.now() + 86_400_000).toISOString(),
      notes: 'Synthetic application API lifecycle fixture.',
      preparationChecklist: checklist
    }, { id: application.id })), 'application PATCH');

    const preparationRead = await getApplicationPreparation(event(
      'GET',
      '/api/applications/' + application.id + '/preparation',
      undefined,
      { id: application.id }
    ));
    assertSuccessful(preparationRead, 'application preparation GET');
    const preparationSaved = await patchApplicationPreparation(event(
      'PATCH',
      '/api/applications/' + application.id + '/preparation',
      { resumeId: null, tailoringId: null, coverLetterId: null, attachmentIds: [] },
      { id: application.id }
    ));
    assertSuccessful(preparationSaved, 'application preparation PATCH');

    const reviewRead = await getApplicationReview(event(
      'GET',
      '/api/applications/' + application.id + '/review',
      undefined,
      { id: application.id }
    ));
    assertSuccessful(reviewRead, 'application review GET');
    assertSuccessful(await postApplicationReview(event(
      'POST',
      '/api/applications/' + application.id + '/review',
      { action: 'edit' },
      { id: application.id }
    )), 'application review edit POST');

    const savedAnswer = await postApplicationAnswer(event(
      'POST',
      '/api/applications/' + application.id + '/answers',
      {
        questionKey: 'screening-question-123',
        prompt: 'Which troubleshooting tools have you used?',
        answer: 'I have used shell tools, logs, and SQL queries to troubleshoot software issues.',
        reviewed: true
      },
      { id: application.id }
    ));
    assertSuccessful(savedAnswer, 'application screening-answer POST');
    expect(answerBoundary.save).toHaveBeenCalled();
    expect(answerBoundary.save.mock.calls[0]?.slice(0, 4)).toEqual([
      application.id,
      'screening-question-123',
      'I have used shell tools, logs, and SQL queries to troubleshoot software issues.',
      true
    ]);

    const interviewPreparation = await saveInterviewPreparation(event(
      'PUT',
      '/api/applications/' + application.id + '/interview-preparation',
      {
        rounds: [{
          id: 'phone-screen',
          name: 'Phone screen',
          scheduledAt: null,
          format: 'phone',
          locationOrLink: '',
          interviewers: 'Synthetic interviewer',
          notes: 'Practice technical troubleshooting examples.'
        }],
        answers: {},
        questionsToAsk: ['How are support escalations handled?'],
        starStories: [{
          id: 'support-example',
          title: 'Documented a repeatable fix',
          situation: 'A user reported a recurring software problem.',
          task: 'Find the underlying cause.',
          action: 'Reproduced the issue and tested a fix.',
          result: 'Created a verified troubleshooting guide.',
          relatedRequirement: 'Technical support'
        }],
        checklist: {
          researchedEmployer: true,
          reviewedJobDescription: true,
          preparedExamples: true,
          practicedAnswers: false,
          preparedQuestions: true,
          confirmedInterviewDetails: false,
          testedTravelOrTechnology: true
        },
        notes: 'Synthetic interview preparation.'
      },
      { id: application.id }
    ));
    assertSuccessful(interviewPreparation, 'interview preparation PUT');
    expect((await interviewPreparation.json() as { preparation: { rounds: Array<{ id: string }> } }).preparation.rounds[0]?.id)
      .toBe('phone-screen');

    assertSuccessful(await updateApplication(event('PATCH', '/api/applications/' + application.id, {
      status: 'offer'
    }, { id: application.id })), 'application offer status PATCH');

    const rating = { rating: 4, importance: 3, notes: 'Synthetic evaluation.' };
    const offer = await saveOfferEvaluation(event(
      'PUT',
      '/api/applications/' + application.id + '/offer-evaluation',
      {
        writtenOfferReceived: false,
        offerReceivedAt: null,
        responseDeadline: null,
        startDate: null,
        basePayAmount: 85000,
        basePayCurrency: 'USD',
        basePayPeriod: 'year',
        hoursPerWeek: 40,
        targetAnnualBonus: null,
        signingBonus: null,
        annualEquityEstimate: null,
        equityNotes: '',
        paidTimeOffDays: null,
        employeeHealthPremiumMonthly: null,
        retirementMatchPercent: null,
        benefitNotes: '',
        workArrangement: 'remote',
        workLocation: 'United States',
        commuteDaysPerWeek: null,
        contingencyNotes: '',
        writtenTermsReviewed: false,
        compensationConfirmed: false,
        benefitEligibilityConfirmed: false,
        workArrangementConfirmed: true,
        contingenciesReviewed: false,
        timelineConfirmed: false,
        questionsToClarify: ['Confirm the benefits eligibility date.'],
        ratings: {
          compensation: rating,
          benefits: rating,
          schedule: rating,
          growth: rating,
          stability: rating,
          flexibility: rating,
          commute: rating,
          team: rating
        },
        decision: 'undecided',
        decisionNotes: '',
        negotiationPlan: {
          targetAnnualBasePay: 90000,
          minimumAnnualBasePay: 80000,
          targetSigningBonus: null,
          priorities: ['Base salary'],
          supportingEvidence: 'Synthetic offer-comparison fixture.',
          fallbackOptions: '',
          privateNotes: ''
        }
      },
      { id: application.id }
    ));
    assertSuccessful(offer, 'offer evaluation PUT');
    expect((await offer.json() as { evaluation: { basePayCurrency: string } }).evaluation.basePayCurrency)
      .toBe('USD');
  });
});

describe('extension connection management routes', () => {
  it('creates, lists, and revokes a named browser extension connection', async () => {
    const permission = BROWSER_EXTENSION_PERMISSIONS[0];
    const created = await createExtensionConnection(event('POST', '/api/extension/connections', {
      name: 'API contract browser extension',
      permissions: [permission]
    }));
    expect(created.status).toBe(201);
    const result = await created.json() as {
      connection: { id: string; permissions: string[] };
      token: string;
    };
    expect(result.connection.permissions).toEqual([permission]);
    expect(result.token).toMatch(/^maxer_ext_[A-Za-z0-9_-]{43}$/);

    const listed = await listExtensionConnections(event('GET', '/api/extension/connections'));
    assertSuccessful(listed, 'extension connections GET');
    expect((await listed.json() as { connections: Array<{ id: string }> }).connections)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: result.connection.id })]));

    const writeConnectionResponse = await createExtensionConnection(event('POST', '/api/extension/connections', {
      name: 'API contract write-enabled extension',
      permissions: ['jobs:write']
    }));
    expect(writeConnectionResponse.status).toBe(201);
    const writeConnection = await writeConnectionResponse.json() as { token: string; connection: { id: string } };
    const importUrl = 'http://127.0.0.1/api/extension/jobs/import/bulk';
    const importRequest = new Request(importUrl, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + writeConnection.token,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        jobs: [
          {
            url: 'https://jobs.lever.co/api-specialized-employer/extension-one',
            title: 'Synthetic extension import one',
            employerName: 'Synthetic Extension Employer',
            locationText: 'Remote · US'
          },
          {
            url: 'https://jobs.lever.co/api-specialized-employer/extension-two',
            title: 'Synthetic extension import two',
            employerName: 'Synthetic Extension Employer',
            locationText: 'Remote · US'
          }
        ]
      })
    });
    const importedJobs = await postExtensionBulkImport({ request: importRequest } as never);
    expect(importedJobs.status).toBe(201);
    expect(await importedJobs.json()).toMatchObject({ imported: 2, rejected: 0 });
    assertSuccessful(await revokeExtensionConnection(event(
      'DELETE',
      '/api/extension/connections/' + writeConnection.connection.id,
      undefined,
      { id: writeConnection.connection.id }
    )), 'write extension connection DELETE');

    assertSuccessful(await revokeExtensionConnection(event(
      'DELETE',
      '/api/extension/connections/' + result.connection.id,
      undefined,
      { id: result.connection.id }
    )), 'extension connection DELETE');
    const afterRevoke = await listExtensionConnections(event('GET', '/api/extension/connections'));
    expect((await afterRevoke.json() as { connections: Array<{ id: string; revokedAt: string | null }> }).connections)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: result.connection.id, revokedAt: expect.any(String) })]));
  });
});

describe('recommendation service routes', () => {
  it('reads model analytics and reranks a valid selected job set through the local model boundary', async () => {
    const job = addManualJob({
      title: 'API specialized rerank engineer',
      employerName: 'Synthetic Rerank Employer',
      locationText: 'Remote',
      url: 'https://jobs.lever.co/api-specialized-contract/rerank',
      descriptionText: 'A synthetic job used to exercise the recommendation rerank route.'
    });
    const analytics = await getRecommendationAnalytics(event('GET', '/api/recommendations/analytics?days=30'));
    assertSuccessful(analytics, 'recommendation analytics GET');
    expect((await analytics.json() as { analytics: { windowDays: number } }).analytics.windowDays).toBe(30);

    boundaries.rerank.mockResolvedValue({
      orderedIds: [job.id],
      model: 'synthetic-reranker',
      rerankedCount: 1,
      source: 'local-model'
    });
    const reranked = await rerankRecommendations(event('POST', '/api/recommendations/rerank', {
      jobIds: [job.id]
    }));
    assertSuccessful(reranked, 'recommendation rerank POST');
    expect((await reranked.json() as { result: { orderedIds: string[] } }).result.orderedIds).toEqual([job.id]);
    expect(boundaries.rerank).toHaveBeenCalledWith([job.id]);
  });

  it('enables semantic indexing, reads status, and resets recommendation behavior signals', async () => {
    assertSuccessful(await getSemanticRecommendations(event('GET', '/api/recommendations/semantic')), 'semantic recommendations GET');
    const enabled = await postSemanticRecommendations(event('POST', '/api/recommendations/semantic', {
      action: 'index'
    }));
    expect(enabled.status).toBe(202);
    expect((await enabled.json() as { ok: boolean }).ok).toBe(true);

    const installed = await postSemanticRecommendations(event('POST', '/api/recommendations/semantic', {
      action: 'install'
    }));
    expect(installed.status).toBe(202);
    expect((await installed.json() as { semantic: { enabled: boolean } }).semantic.enabled).toBe(true);
    expect(boundaries.installRecommendationSemanticAssets).toHaveBeenCalledTimes(1);
    expect(boundaries.testRecommendationEmbedding).toHaveBeenCalledTimes(1);

    const reset = await resetRecommendationSignals(event('POST', '/api/recommendations/signals/reset', {
      scope: 'behavior'
    }));
    expect(reset.status).toBe(202);
    expect((await reset.json() as { ok: boolean }).ok).toBe(true);

    const benchmark = await benchmarkSemanticRecommendations(event(
      'POST',
      '/api/recommendations/semantic/benchmark'
    ));
    expect(benchmark.status).toBe(409);
    expect((await benchmark.json() as { benchmark: { ready: boolean } }).benchmark.ready).toBe(false);
    expect(boundaries.benchmarkEmbeddings).toHaveBeenCalled();
  });
});

describe('source lifecycle and defaults routes', () => {
  it('creates and lists a synthetic supported source, reads its history, and updates global permissions', async () => {
    const created = await createSource(event('POST', '/api/sources', {
      kind: 'lever',
      displayName: 'Synthetic Lever API source',
      identifier: 'api-specialized-employer'
    }));
    expect(created.status).toBe(201);
    const source = await created.json() as { id: string };
    expect(source.id).toEqual(expect.any(String));

    const trustedPermissions = await putSourcePermissions(event(
      'PUT',
      '/api/sources/' + source.id + '/permissions',
      {
        capabilities: SOURCE_JOB_CAPABILITIES.map((capability) => ({
          capability,
          usesDefault: false,
          allowed: true
        }))
      },
      { id: source.id }
    ));
    assertSuccessful(trustedPermissions, 'trusted ATS source permissions PUT');

    const listed = await listSources(event('GET', '/api/sources'));
    assertSuccessful(listed, 'sources GET');
    expect((await listed.json() as { sources: Array<{ id: string }> }).sources)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: source.id })]));

    const history = await getSourceHistory(event(
      'GET',
      '/api/sources/' + source.id + '/history',
      undefined,
      { id: source.id }
    ));
    assertSuccessful(history, 'source history GET');
    expect(await history.json()).toMatchObject({ events: expect.any(Array), hasMore: false });

    const publicPage = await createSource(event('POST', '/api/sources', {
      kind: 'public_page',
      displayName: 'Synthetic public careers page',
      identifier: 'https://careers.example.org/jobs'
    }));
    expect(publicPage.status).toBe(201);
    const publicPageSource = await publicPage.json() as { id: string };
    const policyRead = await getSourcePolicy(event(
      'GET',
      '/api/sources/' + publicPageSource.id + '/policy',
      undefined,
      { id: publicPageSource.id }
    ));
    assertSuccessful(policyRead, 'public page source access policy GET');
    const evidenceUrl = 'https://careers.example.org/terms';
    const policyUpdate = await putSourceAccessPolicy(event(
      'PUT',
      '/api/sources/' + publicPageSource.id + '/policy',
      {
        status: 'approved',
        evidenceUrl,
        termsUrl: evidenceUrl,
        attributionText: 'Synthetic source policy fixture.',
        retentionDays: 90,
        requestsPerMinute: 10,
        maxPages: 3,
        reviewNotes: 'Synthetic test-only public careers page permission.',
        approvalExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
        capabilities: SOURCE_JOB_CAPABILITIES.map((capability) => ({
          capability,
          allowed: true,
          usesDefault: false,
          permissionBasis: 'api_documentation',
          evidenceUrl
        }))
      },
      { id: publicPageSource.id }
    ));
    assertSuccessful(policyUpdate, 'public page evidence-backed source policy PUT');
    const testedSource = await testPublicPageSource(event(
      'POST',
      '/api/sources/' + publicPageSource.id + '/test',
      undefined,
      { id: publicPageSource.id }
    ));
    assertSuccessful(testedSource, 'public page source test POST');
    expect((await testedSource.json() as { count: number; pagesFetched: number }).count).toBe(1);
    expect(boundaries.collectPublicPageJobs).toHaveBeenCalledTimes(1);
    assertSuccessful(await patchSource(event(
      'PATCH',
      '/api/sources/' + publicPageSource.id,
      { enabled: true },
      { id: publicPageSource.id }
    )), 'successfully tested public page source enable PATCH');

    const bulkUpdate = await postSourceBulkUpdate(event('POST', '/api/sources/bulk', { enabled: false }));
    assertSuccessful(bulkUpdate, 'bulk source update POST');
    expect(await bulkUpdate.json()).toMatchObject({ ok: true, enabled: false });

    const defaults = await getSourceDefaults(event('GET', '/api/sources/policy-defaults'));
    assertSuccessful(defaults, 'source policy defaults GET');
    const values = (await defaults.json() as { defaults: Record<string, boolean> }).defaults;
    const updated = await putSourceDefaults(event('PUT', '/api/sources/policy-defaults', {
      defaults: {
        'jobs.discover': values['jobs.discover'],
        'jobs.fetch_details': values['jobs.fetch_details'],
        'jobs.store': values['jobs.store'],
        'jobs.display': values['jobs.display']
      }
    }));
    assertSuccessful(updated, 'source policy defaults PUT');
    expect((await updated.json() as { defaults: Record<string, boolean> }).defaults).toEqual(values);
  });
});

describe('Local AI and career resource discovery routes', () => {
  it('acknowledges Local AI setup and searches Hugging Face through a deterministic provider fixture', async () => {
    assertSuccessful(await setupLocalAi(event('POST', '/api/local-ai/setup')), 'Local AI setup POST');
    const response = await searchLocalAiModels(event('POST', '/api/local-ai/search', {
      query: 'nomic embedding',
      includeAbliterated: false
    }));
    assertSuccessful(response, 'Local AI model search POST');
    expect((await response.json() as { models: Array<{ id: string }> }).models)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: 'synthetic-org/nomic-embed-text-gguf' })]));
    expect(boundaries.searchModels).toHaveBeenCalledWith('nomic embedding', false, undefined);

    const discovered = await getLocalAiDiscovery(event('GET', '/api/local-ai/discover'));
    assertSuccessful(discovered, 'Local AI discovery GET');
    expect((await discovered.json() as { files: { models: Array<{ path: string }> } }).files.models[0]?.path)
      .toContain('nomic-embed-text-v1.5');

    const adopted = await postLocalAiDiscovery(event('POST', '/api/local-ai/discover', {
      runtimePath: '/tmp/synthetic-llama-server',
      modelPath: '/tmp/nomic-embed-text-v1.5.Q4_K_M.gguf'
    }));
    assertSuccessful(adopted, 'Local AI discovery adoption POST');
    expect(boundaries.adoptLocalAiFiles).toHaveBeenCalled();

    const tested = await testLocalAi(event('POST', '/api/local-ai/test'));
    assertSuccessful(tested, 'Local AI connectivity test POST');
    expect((await tested.json() as { ok: boolean }).ok).toBe(true);

    const removedManagedFiles = await deleteManagedLocalAi(event('DELETE', '/api/local-ai/managed'));
    assertSuccessful(removedManagedFiles, 'managed Local AI removal DELETE');
    expect(await removedManagedFiles.json()).toMatchObject({ ok: true, overview: { ready: false } });
    expect(boundaries.removeManagedLocalAiFiles).toHaveBeenCalledTimes(1);

    const deprecatedInstall = await installLocalAi(event('POST', '/api/local-ai/install', {
      modelId: 'synthetic/nomic-embed-text'
    }));
    expect(deprecatedInstall.status).toBe(410);
  });

  it('reads and updates local-AI settings through authenticated owner endpoints', async () => {
    const overview = await getLocalAiSettingsOverview(event('GET', '/api/local-ai'));
    assertSuccessful(overview, 'local AI overview GET');
    expect(await overview.json()).toMatchObject({
      overview: { ready: false, models: expect.any(Array) }
    });

    const updated = await patchLocalAiSettings(event('PATCH', '/api/local-ai', {
      enabled: false,
      performanceMode: 'balanced'
    }));
    assertSuccessful(updated, 'local AI settings PATCH');
    expect(await updated.json()).toMatchObject({ ok: true, overview: { ready: false } });

    expect((await getLocalAiSettingsOverview(event('GET', '/api/local-ai', undefined, {}, 0))).status).toBe(401);
    expect((await patchLocalAiSettings(event('PATCH', '/api/local-ai', {
      enabled: false
    }, {}, 0))).status).toBe(401);
  });

  it('starts a verified local-AI installation only for an authenticated owner and a valid request', async () => {
    const response = await startLocalAiModelInstall(event('POST', '/api/local-ai', {
      kind: 'recommended',
      modelId: 'qwen35-general-4b',
      enableJobMatching: true
    }));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      install: {
        id: 'synthetic-local-ai-install',
        status: 'running',
        modelId: 'qwen35-general-4b'
      }
    });
    expect(boundaries.startLocalAiInstall).toHaveBeenCalledWith('recommended', 'qwen35-general-4b', {
      enableJobMatching: true
    });

    const missingModelId = await startLocalAiModelInstall(event('POST', '/api/local-ai', { kind: 'model' }));
    expect(missingModelId.status).toBe(400);

    const unexpectedField = await startLocalAiModelInstall(event('POST', '/api/local-ai', {
      kind: 'runtime',
      shellCommand: 'should-not-be-accepted'
    }));
    expect(unexpectedField.status).toBe(400);

    const unauthorized = await startLocalAiModelInstall(event('POST', '/api/local-ai', {
      kind: 'runtime'
    }, {}, 0));
    expect(unauthorized.status).toBe(401);
    expect(boundaries.startLocalAiInstall).toHaveBeenCalledTimes(1);
  });

  it('validates career-resource discovery and records a valid owner preference', async () => {
    const response = await discoverCareerResources(event('POST', '/api/career-learning-resources/discover', {
      occupationCode: '15-1252.00',
      query: 'software engineering learning resources',
      provider: 'tavily',
      consent: true
    }));
    assertSuccessful(response, 'career resource discover POST');
    expect((await response.json() as { resources: Array<{ url: string }> }).resources[0]?.url)
      .toBe('https://learning.example.org/software-engineering');
    expect(boundaries.discoverResources).toHaveBeenCalledWith(1, expect.objectContaining({
      occupationCode: '15-1252.00',
      consent: true
    }));

    const preference = await setCareerRecommendationPreference(event(
      'POST',
      '/api/career-learning-resources/recommendations',
      {
        occupationCode: '15-1252.00',
        resourceUrl: 'https://exercism.org/tracks',
        hidden: true
      }
    ));
    assertSuccessful(preference, 'career resource recommendation preference POST');
    expect((await preference.json() as { hidden: boolean }).hidden).toBe(true);
  });
});

describe('remaining API route contracts', () => {
  it('starts a community model install only after exact license acceptance', async () => {
    const response = await installCommunityModel(event('POST', '/api/local-ai/community', {
      repository: 'community/synthetic-model',
      revision: 'a'.repeat(40),
      filename: 'synthetic-model.Q4_K_M.gguf',
      sizeBytes: 2 * 1024 * 1024,
      sha256: 'b'.repeat(64),
      license: 'Apache-2.0',
      licenseAccepted: true
    }));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ install: { id: 'synthetic-community-install', status: 'running' } });
    expect(boundaries.startCommunityModelInstall).toHaveBeenCalledWith(expect.objectContaining({
      repository: 'community/synthetic-model',
      licenseAccepted: true
    }));
  });

  it('returns application workflow desktop status without starting a browser', async () => {
    const response = await getWorkflowDesktopStatus(event('GET', '/api/application-workflow/desktop-status'));
    assertSuccessful(response, 'application workflow desktop status GET');
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('creates a short-lived guest session with secure cookie attributes', async () => {
    const cookieWrites: Array<[string, string, Record<string, unknown>]> = [];
    const response = await postGuestSession({
      cookies: { set: (name: string, value: string, options: Record<string, unknown>) => cookieWrites.push([name, value, options]) }
    } as never);
    assertSuccessful(response, 'guest session POST');
    expect(await response.json()).toEqual({ ok: true, guest: true });
    expect(cookieWrites).toHaveLength(1);
    expect(cookieWrites[0]?.[0]).toBe('maxer_guest');
    expect(cookieWrites[0]?.[1]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookieWrites[0]?.[2]).toMatchObject({ path: '/', httpOnly: true, sameSite: 'strict', maxAge: 7200 });
  });

  it('rewrites a confirmed resume section through the consented local-AI boundary', async () => {
    const response = await postResumeBuilderAiRewrite(event('POST', '/api/resume-builder/ai-rewrite', {
      sectionId: 'summary',
      sectionTitle: 'Professional summary',
      content: 'I troubleshoot software issues and write clear support documentation.',
      instruction: 'Make this more concise without adding unsupported facts.',
      consent: true
    }));
    assertSuccessful(response, 'resume builder AI rewrite POST');
    expect(await response.json()).toMatchObject({
      content: 'Troubleshoot software systems, verify fixes, and document clear resolutions.',
      provider: 'synthetic-local-ai',
      changed: true
    });
    expect(boundaries.rewriteResumeSection).toHaveBeenCalledWith(expect.objectContaining({
      sectionId: 'summary',
      instruction: 'Make this more concise without adding unsupported facts.'
    }));
  });
});

describe('resume builder export API', () => {
  it('generates a text resume from a valid structured document request', async () => {
    const response = await exportResumeBuilderDocument(event('POST', '/api/resume-builder', {
      format: 'txt',
      template: 'modern',
      content: {
        fullName: 'API Contract Resume User',
        email: 'resume@example.test',
        phone: '6125550100',
        location: 'Minneapolis, MN',
        targetTitle: 'Software Support Specialist',
        targetEmployer: 'Synthetic Resume Export Employer',
        summary: 'Troubleshoot software issues and document clear resolutions.',
        skills: 'Troubleshooting, testing, documentation',
        experience: 'Reproduced issues, tested fixes, and documented resolutions.',
        education: 'Associate degree coursework',
        certifications: '',
        projects: 'Built a local-first job tracker.',
        volunteerExperience: '',
        awards: '',
        languages: ''
      }
    }));
    assertSuccessful(response, 'resume builder text export POST');
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(await response.text()).toContain('Software Support Specialist');
  });
});
