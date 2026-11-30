import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addManualJob } from '#lib/server/jobs.js';
import { BROWSER_EXTENSION_PERMISSIONS } from '#lib/server/browser-extension-connections.js';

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
import { GET as getSourceHistory } from './sources/[id]/history/+server.js';
import { GET as getSourceDefaults, PUT as putSourceDefaults } from './sources/policy-defaults/+server.js';
import { POST as setupLocalAi } from './local-ai/setup/+server.js';
import { POST as searchLocalAiModels } from './local-ai/search/+server.js';
import { POST as discoverCareerResources } from './career-learning-resources/discover/+server.js';
import { POST as setCareerRecommendationPreference } from './career-learning-resources/recommendations/+server.js';
import { POST as exportResumeBuilderDocument } from './resume-builder/+server.js';

const answerBoundary = vi.hoisted(() => ({ questions: vi.fn(), save: vi.fn() }));

const boundaries = vi.hoisted(() => ({
  rerank: vi.fn(),
  searchModels: vi.fn(),
  discoverResources: vi.fn()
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
vi.mock('#lib/server/local-ai.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/local-ai.js')>();
  return { ...actual, searchHuggingFaceModels: boundaries.searchModels };
});
vi.mock('#lib/server/career-resource-discovery.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/career-resource-discovery.js')>();
  return { ...actual, discoverCareerLearningResources: boundaries.discoverResources };
});

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, body?: unknown, params: Record<string, string> = {}, ownerId = 1): never {
  const url = new URL(path, 'http://127.0.0.1');
  const hasBody = body !== undefined;
  const request = new Request(url, {
    method,
    headers: hasBody ? { 'content-type': 'application/json' } : undefined,
    ...(hasBody ? { body: JSON.stringify(body) } : {})
  });
  return {
    locals: { ownerId, requestId: 'api-specialized-positive-contract-test' },
    params,
    url,
    request
  } as never;
}

function assertSuccessful(response: Response, label: string): void {
  expect(response.status, label + ' status').toBeGreaterThanOrEqual(200);
  expect(response.status, label + ' status').toBeLessThan(300);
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
  boundaries.searchModels.mockResolvedValue([{
    id: 'synthetic-org/nomic-embed-text-gguf',
    url: 'https://huggingface.co/synthetic-org/nomic-embed-text-gguf',
    description: 'Synthetic model discovery fixture.',
    license: 'apache-2.0',
    downloads: 1000,
    likes: 10,
    lastModified: '2026-11-29T00:00:00.000Z',
    pipelineTag: 'feature-extraction',
    quantizations: ['Q4_K_M']
  }]);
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
    const application = await created.json() as { id: string; jobId: string; existing: boolean };
    expect(application).toMatchObject({ jobId: job.id, existing: false });
    expect(application.id).toMatch(/^[0-9a-f-]{36}$/i);

    const listed = await listApplications(event('GET', '/api/applications'));
    assertSuccessful(listed, 'applications GET');
    expect((await listed.json() as { applications: Array<{ id: string }> }).applications)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: application.id })]));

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

    const reset = await resetRecommendationSignals(event('POST', '/api/recommendations/signals/reset', {
      scope: 'behavior'
    }));
    expect(reset.status).toBe(202);
    expect((await reset.json() as { ok: boolean }).ok).toBe(true);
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
    expect(boundaries.searchModels).toHaveBeenCalledWith('nomic embedding', false);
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
        resourceUrl: 'https://learning.example.org/software-engineering',
        hidden: true
      }
    ));
    assertSuccessful(preference, 'career resource recommendation preference POST');
    expect((await preference.json() as { hidden: boolean }).hidden).toBe(true);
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
