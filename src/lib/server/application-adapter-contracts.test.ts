import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { APPLICATION_ADAPTER_IDS, getApplicationAdapterMaturity, isApplicationAdapterHost } from '../application-adapters.js';
import {
  APPLICATION_ADAPTER_SUBMISSION_SERIALIZERS,
  assessAdapterSubmissionResponse,
  getAdapterSubmissionContract,
  listAdapterSubmissionContracts,
  serializeAdapterSubmissionByProvider
} from './application-adapter-contracts.js';

const providers = ['greenhouse', 'lever', 'ashby', 'workday', 'icims', 'smartrecruiters'] as const;
const hosts: Record<string, string> = {
  greenhouse: 'boards.greenhouse.io',
  lever: 'jobs.lever.co',
  ashby: 'jobs.ashbyhq.com',
  workday: 'acme.myworkdayjobs.com',
  icims: 'careers.icims.com',
  smartrecruiters: 'jobs.smartrecruiters.com'
};
const paths: Record<string, string> = {
  greenhouse: '/jobs/123/apply',
  lever: '/applications',
  ashby: '/apply',
  workday: '/jobapplication',
  icims: '/candidate-application',
  smartrecruiters: '/submit'
};
const key = 'a'.repeat(64);
const requestFor = (provider: typeof providers[number]) => ({
  url: `https://${hosts[provider]}${paths[provider]}`,
  method: 'POST',
  contentType: 'application/x-www-form-urlencoded',
  body: Buffer.from('first_name=Jane&last_name=Doe&email=jane%40example.com')
});

describe('ATS submission contracts', () => {
  it('defines a separate capture and response contract for each specialized adapter', () => {
    expect(APPLICATION_ADAPTER_IDS.filter((id) => getApplicationAdapterMaturity(id) === 'provider-specialized').toSorted()).toEqual([...providers].toSorted());
    expect(listAdapterSubmissionContracts().map((item) => item.adapterId).toSorted()).toEqual([...providers].toSorted());
    for (const provider of providers) {
      const contract = getAdapterSubmissionContract(provider);
      expect(contract?.serializer.directApiEnabled).toBe(false);
      expect(contract?.serializer.mutatesPayload).toBe(false);
      expect(contract?.serializer.verification).toBe('not-live-verified');
      expect(contract?.evidence).toEqual({
        requestSamples: 'synthetic-only',
        responseSamples: 'synthetic-only',
        liveRequestAcceptance: 'not-verified',
        liveResponseAcceptance: 'not-verified',
        liveVerifiedAt: null
      });
      expect(APPLICATION_ADAPTER_SUBMISSION_SERIALIZERS[provider]).toBeTypeOf('function');
      expect(contract?.response.automaticConfirmation).toBe(false);
      expect(contract?.response.humanVerificationRequired).toBe(true);
    }
  });

  it.each(providers)('%s fingerprints its exact same-origin captured POST without rewriting it', (provider) => {
    const request = requestFor(provider);
    const originalBodyHash = createHash('sha256').update(request.body).digest('hex');
    expect(isApplicationAdapterHost(hosts[provider]!, provider)).toBe(true);
    const result = serializeAdapterSubmissionByProvider(provider, {
      documentUrl: `https://${hosts[provider]}/careers`,
      request,
      secretHex: key
    });
    expect(result.state).toBe('capture-validated');
    const validated = result as Extract<typeof result, { state: 'capture-validated' }>;
    expect(validated.snapshot.rawBodyFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(validated.snapshot.action).toBe(request.url);
    expect(validated.directApiEnabled).toBe(false);
    expect(createHash('sha256').update(request.body).digest('hex')).toBe(originalBodyHash);
  });

  it.each(providers)('%s rejects cross-origin and unsupported endpoints', (provider) => {
    const request = requestFor(provider);
    expect(serializeAdapterSubmissionByProvider(provider, {
      documentUrl: 'https://jobs.example.com/apply', request, secretHex: key
    }).state).toBe('rejected');
    expect(serializeAdapterSubmissionByProvider(provider, {
      documentUrl: `https://${hosts[provider]}/careers`,
      request: { ...request, url: `https://${hosts[provider]}/uploads/resume` },
      secretHex: key
    }).state).toBe('rejected');
  });

  it.each(providers)('%s response evidence remains a manual-verification candidate', (provider) => {
    const confirmationPaths: Record<string, string> = {
      greenhouse: '/confirmation/123',
      lever: '/confirmation',
      ashby: '/application-submitted',
      workday: '/application-submitted',
      icims: '/jobapp-confirmation',
      smartrecruiters: '/application-success'
    };
    const assessment = assessAdapterSubmissionResponse({
      adapterId: provider,
      requestUrl: requestFor(provider).url,
      finalUrl: `https://${hosts[provider]}${confirmationPaths[provider]}`,
      httpStatus: 200,
      pageText: 'Thank you for applying. Your application was received. Application reference: ABC12345',
      receiptReferencePresent: true
    });
    expect(assessment.state).toBe('possible-success');
    expect(assessment.automaticConfirmationAllowed).toBe(false);
    expect(assessment.requiresHumanVerification).toBe(true);
  });

  it('never upgrades response evidence to an accepted submission', () => {
    const assessment = assessAdapterSubmissionResponse({
      adapterId: 'greenhouse',
      requestUrl: 'https://boards.greenhouse.io/jobs/123/apply',
      finalUrl: 'https://boards.greenhouse.io/confirmation/123',
      httpStatus: 200,
      pageText: 'Thank you for applying. Application received.',
      receiptReferencePresent: true
    });
    expect(assessment.state).toBe('possible-success');
    expect(assessment.automaticConfirmationAllowed).toBe(false);
    expect(assessment.requiresHumanVerification).toBe(true);
  });

  it('rejects credentialed and nonstandard-port confirmation URLs', () => {
    const assessment = assessAdapterSubmissionResponse({
      adapterId: 'lever',
      requestUrl: 'https://jobs.lever.co/apply',
      finalUrl: 'https://candidate:secret@jobs.lever.co:444/confirmation',
      httpStatus: 200,
      pageText: 'Thank you for applying. Application reference: ABC12345',
      receiptReferencePresent: true
    });
    expect(assessment.state).toBe('unknown');
    expect(assessment.evidence.sameOrigin).toBe(false);
  });

  it('does not treat success wording without a route and receipt as acceptance', () => {
    const assessment = assessAdapterSubmissionResponse({
      adapterId: 'lever',
      requestUrl: 'https://jobs.lever.co/apply',
      finalUrl: 'https://jobs.lever.co/apply',
      httpStatus: 200,
      pageText: 'Thank you for applying.',
      receiptReferencePresent: false
    });
    expect(assessment.state).toBe('unknown');
  });

  it('flags explicit failure wording as rejected', () => {
    const assessment = assessAdapterSubmissionResponse({
      adapterId: 'ashby',
      requestUrl: 'https://jobs.ashbyhq.com/apply',
      finalUrl: 'https://jobs.ashbyhq.com/apply',
      httpStatus: 200,
      pageText: 'There was an error submitting your application.',
      receiptReferencePresent: false
    });
    expect(assessment.state).toBe('rejected');
  });
});
