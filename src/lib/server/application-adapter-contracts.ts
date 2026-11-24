import {
  isApplicationAdapterHost,
  isApplicationAdapterApiSubmissionPath,
  type ApplicationAdapterId
} from '../application-adapters.js';
import {
  createSubmissionPayloadSnapshotFromRequest,
  type SubmissionPayloadRequest,
  type SubmissionPayloadSnapshot
} from './application-submission-payload.js';

export const APPLICATION_ADAPTER_CONTRACT_VERSION = 1 as const;
export type SubmissionContractState = 'capture-validated' | 'rejected';
export type SubmissionResponseState = 'possible-success' | 'rejected' | 'unknown';

export interface AdapterSubmissionContract {
  adapterId: ApplicationAdapterId;
  version: typeof APPLICATION_ADAPTER_CONTRACT_VERSION;
  serializer: {
    kind: 'exact-browser-request-capture';
    directApiEnabled: false;
    mutatesPayload: false;
    liveAcceptance: 'required';
    verification: 'not-live-verified';
  };
  request: {
    method: 'POST';
    encodings: readonly ['application/json', 'multipart/form-data', 'application/x-www-form-urlencoded'];
    sameOrigin: true;
    exactBodyFingerprint: true;
  };
  evidence: {
    requestSamples: 'synthetic-only';
    responseSamples: 'synthetic-only';
    liveRequestAcceptance: 'not-verified';
    liveResponseAcceptance: 'not-verified';
    liveVerifiedAt: null;
  };
  response: {
    automaticConfirmation: false;
    humanVerificationRequired: true;
    routePattern: RegExp;
    positivePhrases: readonly string[];
    negativePhrases: readonly string[];
  };
}

const ENCODINGS = ['application/json', 'multipart/form-data', 'application/x-www-form-urlencoded'] as const;
const POSITIVE_CONFIRMATION_PHRASES = [
  'thank you for applying',
  'application received',
  'application submitted',
  'we received your application',
  'your application was received',
  'successfully submitted'
] as const;
const NEGATIVE_CONFIRMATION_PHRASES = [
  'unable to submit your application',
  'application was not submitted',
  'submission failed',
  'there was an error submitting',
  'please correct the errors below'
] as const;

const SYNTHETIC_ONLY_EVIDENCE: AdapterSubmissionContract['evidence'] = {
  requestSamples: 'synthetic-only',
  responseSamples: 'synthetic-only',
  liveRequestAcceptance: 'not-verified',
  liveResponseAcceptance: 'not-verified',
  liveVerifiedAt: null
};

type AdapterSubmissionContractDefinition = Omit<AdapterSubmissionContract, 'evidence'>;
const CONTRACTS: Partial<Record<ApplicationAdapterId, AdapterSubmissionContractDefinition>> = {
  greenhouse: {
    adapterId: 'greenhouse', version: APPLICATION_ADAPTER_CONTRACT_VERSION,
    serializer: { kind: 'exact-browser-request-capture', directApiEnabled: false, mutatesPayload: false, liveAcceptance: 'required', verification: 'not-live-verified' },
    request: { method: 'POST', encodings: ENCODINGS, sameOrigin: true, exactBodyFingerprint: true },
    response: { automaticConfirmation: false, humanVerificationRequired: true, routePattern: /(?:thank.?you|confirmation|application.?received|submitted|success)/i, positivePhrases: POSITIVE_CONFIRMATION_PHRASES, negativePhrases: NEGATIVE_CONFIRMATION_PHRASES }
  },
  lever: {
    adapterId: 'lever', version: APPLICATION_ADAPTER_CONTRACT_VERSION,
    serializer: { kind: 'exact-browser-request-capture', directApiEnabled: false, mutatesPayload: false, liveAcceptance: 'required', verification: 'not-live-verified' },
    request: { method: 'POST', encodings: ENCODINGS, sameOrigin: true, exactBodyFingerprint: true },
    response: { automaticConfirmation: false, humanVerificationRequired: true, routePattern: /(?:thank.?you|confirmation|application.?submitted|success)/i, positivePhrases: POSITIVE_CONFIRMATION_PHRASES, negativePhrases: NEGATIVE_CONFIRMATION_PHRASES }
  },
  ashby: {
    adapterId: 'ashby', version: APPLICATION_ADAPTER_CONTRACT_VERSION,
    serializer: { kind: 'exact-browser-request-capture', directApiEnabled: false, mutatesPayload: false, liveAcceptance: 'required', verification: 'not-live-verified' },
    request: { method: 'POST', encodings: ENCODINGS, sameOrigin: true, exactBodyFingerprint: true },
    response: { automaticConfirmation: false, humanVerificationRequired: true, routePattern: /(?:application.?submitted|confirmation|thank.?you|success)/i, positivePhrases: POSITIVE_CONFIRMATION_PHRASES, negativePhrases: NEGATIVE_CONFIRMATION_PHRASES }
  },
  workday: {
    adapterId: 'workday', version: APPLICATION_ADAPTER_CONTRACT_VERSION,
    serializer: { kind: 'exact-browser-request-capture', directApiEnabled: false, mutatesPayload: false, liveAcceptance: 'required', verification: 'not-live-verified' },
    request: { method: 'POST', encodings: ENCODINGS, sameOrigin: true, exactBodyFingerprint: true },
    response: { automaticConfirmation: false, humanVerificationRequired: true, routePattern: /(?:candidate.?home|application.?submitted|confirmation|thank.?you|success)/i, positivePhrases: POSITIVE_CONFIRMATION_PHRASES, negativePhrases: NEGATIVE_CONFIRMATION_PHRASES }
  },
  icims: {
    adapterId: 'icims', version: APPLICATION_ADAPTER_CONTRACT_VERSION,
    serializer: { kind: 'exact-browser-request-capture', directApiEnabled: false, mutatesPayload: false, liveAcceptance: 'required', verification: 'not-live-verified' },
    request: { method: 'POST', encodings: ENCODINGS, sameOrigin: true, exactBodyFingerprint: true },
    response: { automaticConfirmation: false, humanVerificationRequired: true, routePattern: /(?:jobapp.?confirmation|confirmation|thank.?you|success)/i, positivePhrases: POSITIVE_CONFIRMATION_PHRASES, negativePhrases: NEGATIVE_CONFIRMATION_PHRASES }
  },
  smartrecruiters: {
    adapterId: 'smartrecruiters', version: APPLICATION_ADAPTER_CONTRACT_VERSION,
    serializer: { kind: 'exact-browser-request-capture', directApiEnabled: false, mutatesPayload: false, liveAcceptance: 'required', verification: 'not-live-verified' },
    request: { method: 'POST', encodings: ENCODINGS, sameOrigin: true, exactBodyFingerprint: true },
    response: { automaticConfirmation: false, humanVerificationRequired: true, routePattern: /(?:application.?success|confirmation|thank.?you|submitted)/i, positivePhrases: POSITIVE_CONFIRMATION_PHRASES, negativePhrases: NEGATIVE_CONFIRMATION_PHRASES }
  }
};

export function getAdapterSubmissionContract(adapterId: ApplicationAdapterId): AdapterSubmissionContract | null {
  const contract = CONTRACTS[adapterId];
  return contract ? { ...contract, evidence: SYNTHETIC_ONLY_EVIDENCE } : null;
}

export interface SerializeAdapterSubmissionInput {
  adapterId: ApplicationAdapterId;
  documentUrl: string;
  request: SubmissionPayloadRequest;
  secretHex: string;
}

export interface SerializedAdapterSubmission {
  state: 'capture-validated';
  adapterId: ApplicationAdapterId;
  contractVersion: typeof APPLICATION_ADAPTER_CONTRACT_VERSION;
  serializer: 'exact-browser-request-capture';
  directApiEnabled: false;
  snapshot: SubmissionPayloadSnapshot;
}

export interface RejectedAdapterSubmission {
  state: 'rejected';
  adapterId: ApplicationAdapterId;
  reason: string;
}

export type AdapterSubmissionSerializationResult = SerializedAdapterSubmission | RejectedAdapterSubmission;

export function serializeCapturedAdapterSubmission(input: SerializeAdapterSubmissionInput): AdapterSubmissionSerializationResult {
  const reject = (reason: string): RejectedAdapterSubmission => ({
    state: 'rejected',
    adapterId: input.adapterId,
    reason
  });
  const contract = getAdapterSubmissionContract(input.adapterId);
  if (!contract) return reject('No provider-specific request contract is available.');
  let pageUrl: URL;
  let requestUrl: URL;
  try {
    pageUrl = new URL(input.documentUrl);
    requestUrl = new URL(input.request.url);
  } catch {
    return reject('The employer page or captured request URL is invalid.');
  }
  if (pageUrl.protocol !== 'https:' || pageUrl.username || pageUrl.password || pageUrl.port ||
      requestUrl.protocol !== 'https:' || requestUrl.username || requestUrl.password || requestUrl.port) {
    return reject('The employer page and captured request must use HTTPS without credentials or custom ports.');
  }
  if (pageUrl.origin !== requestUrl.origin) return reject('The captured request is not same-origin with the employer application page.');
  if (!isApplicationAdapterHost(pageUrl.hostname, input.adapterId) ||
      !isApplicationAdapterHost(requestUrl.hostname, input.adapterId)) {
    return reject('The captured request host does not match the selected ATS adapter.');
  }
  if (input.request.method.toUpperCase() !== contract.request.method) return reject('The captured request method is not supported.');
  const mediaType = input.request.contentType.split(';', 1)[0]!.trim().toLowerCase();
  if (!(contract.request.encodings as readonly string[]).includes(mediaType)) return reject('The captured request encoding is not supported.');
  if (!isApplicationAdapterApiSubmissionPath(input.adapterId, requestUrl.href)) {
    return reject('The request path is not a recognized application-submission endpoint for this adapter.');
  }
  const snapshot = createSubmissionPayloadSnapshotFromRequest(input.request, input.secretHex, input.adapterId);
  if (!snapshot?.rawBodyFingerprint || snapshot.action !== requestUrl.href) {
    return reject('The request body could not be parsed and fingerprinted without changing its bytes.');
  }
  return {
    state: 'capture-validated',
    adapterId: input.adapterId,
    contractVersion: contract.version,
    serializer: contract.serializer.kind,
    directApiEnabled: false,
    snapshot
  };
}

export interface AdapterSubmissionResponseObservation {
  adapterId: ApplicationAdapterId;
  requestUrl: string;
  finalUrl: string;
  httpStatus: number;
  pageText: string;
  receiptReferencePresent: boolean;
}

export interface AdapterSubmissionResponseAssessment {
  state: SubmissionResponseState;
  automaticConfirmationAllowed: false;
  requiresHumanVerification: true;
  evidence: {
    sameOrigin: boolean;
    successfulHttpStatus: boolean;
    confirmationRoute: boolean;
    positiveText: boolean;
    negativeText: boolean;
    receiptReferencePresent: boolean;
  };
}

export function assessAdapterSubmissionResponse(
  observation: AdapterSubmissionResponseObservation
): AdapterSubmissionResponseAssessment {
  const contract = getAdapterSubmissionContract(observation.adapterId);
  let requestUrl: URL | null = null;
  let finalUrl: URL | null = null;
  try {
    requestUrl = new URL(observation.requestUrl);
    finalUrl = new URL(observation.finalUrl);
  } catch {
    requestUrl = null;
    finalUrl = null;
  }
  const safeEmployerUrl = (url: URL | null): url is URL => Boolean(url &&
    url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    isApplicationAdapterHost(url.hostname, observation.adapterId));
  const sameOrigin = safeEmployerUrl(requestUrl) && safeEmployerUrl(finalUrl) &&
    requestUrl.origin === finalUrl.origin;
  const successfulHttpStatus = Number.isInteger(observation.httpStatus) &&
    observation.httpStatus >= 200 && observation.httpStatus < 300;
  const pageText = typeof observation.pageText === 'string' ? observation.pageText.slice(0, 100_000).toLowerCase() : '';
  const positiveText = Boolean(contract && contract.response.positivePhrases.some((phrase) => pageText.includes(phrase)));
  const negativeText = Boolean(contract && contract.response.negativePhrases.some((phrase) => pageText.includes(phrase)));
  const confirmationRoute = Boolean(contract && finalUrl && contract.response.routePattern.test(finalUrl.pathname));
  const receiptReferencePresent = observation.receiptReferencePresent === true;
  const state: SubmissionResponseState = negativeText
    ? 'rejected'
    : sameOrigin && successfulHttpStatus && confirmationRoute && positiveText && receiptReferencePresent
      ? 'possible-success'
      : 'unknown';
  return {
    state,
    automaticConfirmationAllowed: false,
    requiresHumanVerification: true,
    evidence: { sameOrigin, successfulHttpStatus, confirmationRoute, positiveText, negativeText, receiptReferencePresent }
  };
}


export type ProviderSerializerInput = Omit<SerializeAdapterSubmissionInput, 'adapterId'>;
export type ProviderSerializer = (input: ProviderSerializerInput) => AdapterSubmissionSerializationResult;

export const APPLICATION_ADAPTER_SUBMISSION_SERIALIZERS: Readonly<Record<
  'greenhouse' | 'lever' | 'ashby' | 'workday' | 'icims' | 'smartrecruiters',
  ProviderSerializer
>> = {
  greenhouse: (input) => serializeCapturedAdapterSubmission({ ...input, adapterId: 'greenhouse' }),
  lever: (input) => serializeCapturedAdapterSubmission({ ...input, adapterId: 'lever' }),
  ashby: (input) => serializeCapturedAdapterSubmission({ ...input, adapterId: 'ashby' }),
  workday: (input) => serializeCapturedAdapterSubmission({ ...input, adapterId: 'workday' }),
  icims: (input) => serializeCapturedAdapterSubmission({ ...input, adapterId: 'icims' }),
  smartrecruiters: (input) => serializeCapturedAdapterSubmission({ ...input, adapterId: 'smartrecruiters' })
};

export function serializeAdapterSubmissionByProvider(
  adapterId: ApplicationAdapterId,
  input: ProviderSerializerInput
): AdapterSubmissionSerializationResult {
  const serializer = APPLICATION_ADAPTER_SUBMISSION_SERIALIZERS[adapterId as keyof typeof APPLICATION_ADAPTER_SUBMISSION_SERIALIZERS];
  return serializer
    ? serializer(input)
    : { state: 'rejected', adapterId, reason: 'This adapter has no provider-specific application request serializer.' };
}

export function listAdapterSubmissionContracts(): AdapterSubmissionContract[] {
  return Object.keys(CONTRACTS).flatMap((id) => {
    const contract = getAdapterSubmissionContract(id as ApplicationAdapterId);
    return contract ? [contract] : [];
  });
}
