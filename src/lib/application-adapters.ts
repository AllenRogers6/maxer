import { APPLICATION_PLATFORM_CATALOG, detectApplicationPlatform, normalizePublicHttpsUrl } from './application-platforms.js';

export const APPLICATION_ADAPTER_CAPABILITIES = ['open', 'autofill', 'attach_documents', 'screening', 'submit'] as const;
export const DEFAULT_APPLICATION_ADAPTER_CAPABILITIES = ['open', 'autofill', 'screening'] as const;
export type ApplicationAdapterCapability = typeof APPLICATION_ADAPTER_CAPABILITIES[number];

export const APPLICATION_ADAPTER_IDS = ['greenhouse', 'lever', 'ashby', 'workday', 'icims', 'smartrecruiters', 'oracle-taleo', 'successfactors', 'bamboohr', 'adp', 'ukg', 'jobvite', 'workable', 'jazzhr', 'breezyhr', 'recruitee', 'teamtailor', 'pinpoint', 'rippling', 'comeet', 'personio', 'zoho-recruit', 'avature', 'phenom', 'eightfold', 'clearcompany', 'dayforce', 'paylocity', 'paycom', 'careerplug', 'applicantpro', 'jobscore', 'fountain', 'workstream', 'hireology', 'bullhorn', 'custom'] as const;
export type ApplicationAdapterId = typeof APPLICATION_ADAPTER_IDS[number];

export interface ApplicationAdapterUploadSpec {
  maxFileBytes: number;
  maxTotalBytes: number;
  maxFileCount: number;
  allowedExtensions: readonly string[];
  allowedMimeTypes: readonly string[];
  confirmation: 'retained-input-or-rendered-item' | 'rendered-item-and-storage-evidence';
}

export type ApplicationAdapterMaturity = 'recognized-only' | 'generic-manual' | 'provider-specialized';
export interface ApplicationAdapterSubmissionSpec {
  nativeForm: { enabled: boolean; methods: readonly ['POST']; encodings: readonly ['multipart/form-data', 'application/x-www-form-urlencoded'] };
  api: { enabled: false; reason: string };
  apiCapture: { enabled: boolean; methods: readonly ['POST']; encodings: readonly ['application/json', 'multipart/form-data', 'application/x-www-form-urlencoded']; maxRequests: number; sameOriginOnly: true; exactRawBody: true; requiresSeparateUserAttestation: true; pathPatterns: readonly string[] };
  responseConfirmation: { status: 'manual-only'; selectors: readonly string[]; positiveText: readonly string[]; negativeText: readonly string[]; requiresManualVerificationWhenUncertain: true };
}

export interface ApplicationAdapterDefinition {
  id: ApplicationAdapterId;
  displayName: string;
  allowedDomains: readonly string[];
  capabilities: readonly ApplicationAdapterCapability[];
  fieldSelectors: readonly string[];
}

const DEFAULT_CAPABILITIES = APPLICATION_ADAPTER_CAPABILITIES;
const RECOGNIZED_ONLY_CAPABILITIES = ['open'] as const;
const GENERIC_MANUAL_CAPABILITIES = ['open', 'autofill', 'attach_documents', 'screening'] as const;
const PROVIDER_SPECIALIZED_ADAPTERS = new Set<ApplicationAdapterId>(['greenhouse','lever','ashby','workday','icims','smartrecruiters']);
export function getApplicationAdapterMaturity(platformId: ApplicationAdapterId): ApplicationAdapterMaturity {
  if (PROVIDER_SPECIALIZED_ADAPTERS.has(platformId)) return 'provider-specialized';
  return platformId === 'custom' ? 'generic-manual' : 'recognized-only';
}
export function isApplicationAdapterCapabilitySupported(platformId: ApplicationAdapterId, capability: ApplicationAdapterCapability): boolean {
  const maturity = getApplicationAdapterMaturity(platformId);
  if (maturity === 'provider-specialized') return true;
  if (maturity === 'generic-manual') return capability !== 'submit';
  return capability === 'open';
}

export type ApplicationPlatformSupportLevel = 'supported' | 'limited' | 'manual' | 'unavailable';

export interface ApplicationPlatformSupport {
  level: ApplicationPlatformSupportLevel;
  label: 'Supported' | 'Limited' | 'Manual' | 'Unavailable';
  description: string;
}

export function getApplicationPlatformSupport(platformId: string | null | undefined): ApplicationPlatformSupport {
  if (!platformId) {
    return {
      level: 'unavailable',
      label: 'Unavailable',
      description: 'No registered application adapter matches this destination. Complete the application on the employer website.'
    };
  }

  if (!(APPLICATION_ADAPTER_IDS as readonly string[]).includes(platformId)) {
    const recognizedPlatform = APPLICATION_PLATFORM_CATALOG.some((platform) => platform.id === platformId) ||
      ['greenhouse-custom', 'lever-custom', 'my-greenhouse'].includes(platformId);
    return recognizedPlatform
      ? {
          level: 'manual',
          label: 'Manual',
          description: 'This platform is recognized, but Maxer does not have a specialized assisted-application workflow for this destination. Complete the employer form manually.'
        }
      : {
          level: 'unavailable',
          label: 'Unavailable',
          description: 'No registered application adapter matches this destination. Complete the application on the employer website.'
        };
  }

  const maturity = getApplicationAdapterMaturity(platformId as ApplicationAdapterId);
  if (maturity === 'provider-specialized') {
    return {
      level: 'supported',
      label: 'Supported',
      description: 'A provider-specific adapter is available. Employer permissions, required-field review, and exact submission approval still apply.'
    };
  }
  if (maturity === 'generic-manual') {
    return {
      level: 'limited',
      label: 'Limited',
      description: 'A generic same-host workflow is available for supported form assistance. Automatic submission is not supported for this adapter.'
    };
  }
  return {
    level: 'manual',
    label: 'Manual',
    description: 'This provider is recognized, but Maxer does not have a specialized assisted-application workflow. Complete the employer form manually.'
  };
}
const CUSTOM_BLOCKED_HOSTS = ['handshake.com', 'joinhandshake.com'];

export function resolveEmployerApplicationLandingUrl(value: string | null | undefined): string | null {
  if (!value || value.length > 2048) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || !['stripe.com', 'www.stripe.com'].includes(url.hostname.toLowerCase()) ||
      url.username || url.password || url.port) return null;
  const match = /^\/careers\/(?:listing|apply)\/([a-z0-9-]{1,120})\/(\d{1,20})\/?$/i.exec(url.pathname);
  if (!match) return null;
  const pathJobId = match[2];
  if (!pathJobId) return null;
  const jobId = url.searchParams.get('gh_jid') ?? pathJobId;
  if (!/^\d{1,20}$/.test(jobId) || jobId !== match[2]) return null;
  return 'https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=' + jobId;
}

export const APPLICATION_ADAPTER_REGISTRY: Readonly<Record<ApplicationAdapterId, ApplicationAdapterDefinition>> = {
  greenhouse: {
    id: 'greenhouse',
    displayName: 'Greenhouse',
    allowedDomains: ['boards.greenhouse.io', 'job-boards.greenhouse.io', 'boards.eu.greenhouse.io', 'job-boards.eu.greenhouse.io', 'job-boards.cdn.greenhouse.io'],
    capabilities: DEFAULT_CAPABILITIES,
    fieldSelectors: ['#application_form input, #application_form textarea, #application_form select']
  },
  lever: {
    id: 'lever',
    displayName: 'Lever',
    allowedDomains: ['jobs.lever.co', 'jobs.eu.lever.co'],
    capabilities: DEFAULT_CAPABILITIES,
    fieldSelectors: ['.application-form input, .application-form textarea, .application-form select']
  },
  ashby: {
    id: 'ashby',
    displayName: 'Ashby',
    allowedDomains: ['jobs.ashbyhq.com'],
    capabilities: DEFAULT_CAPABILITIES,
    fieldSelectors: ['[data-testid*="application"] input, [data-testid*="application"] textarea, [data-testid*="application"] select']
  },
  workday: {
    id: 'workday',
    displayName: 'Workday Recruiting',
    allowedDomains: ['myworkdayjobs.com', 'myworkdaysite.com'],
    capabilities: DEFAULT_CAPABILITIES,
    fieldSelectors: ['[data-automation-id="formField"] input, [data-automation-id="formField"] textarea, [data-automation-id="formField"] select']
  },
  icims: {
    id: 'icims',
    displayName: 'iCIMS',
    allowedDomains: ['icims.com'],
    capabilities: DEFAULT_CAPABILITIES,
    fieldSelectors: ['#jobapp input, #jobapp textarea, #jobapp select, #icims_form input, #icims_form textarea, #icims_form select']
  },
  smartrecruiters: {
    id: 'smartrecruiters',
    displayName: 'SmartRecruiters',
    allowedDomains: ['jobs.smartrecruiters.com', 'careers.smartrecruiters.com'],
    capabilities: DEFAULT_CAPABILITIES,
    fieldSelectors: ['[data-test*="form"] input, [data-test*="form"] textarea, [data-test*="form"] select']
  },
  'oracle-taleo': {
    id: 'oracle-taleo',
    displayName: 'Oracle Taleo / Recruiting',
    allowedDomains: ['taleo.net', 'oraclecloud.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  successfactors: {
    id: 'successfactors',
    displayName: 'SAP SuccessFactors',
    allowedDomains: ['successfactors.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  bamboohr: {
    id: 'bamboohr',
    displayName: 'BambooHR',
    allowedDomains: ['bamboohr.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  adp: {
    id: 'adp',
    displayName: 'ADP Recruiting',
    allowedDomains: ['adp.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  ukg: {
    id: 'ukg',
    displayName: 'UKG / UltiPro',
    allowedDomains: ['ultipro.com', 'ukg.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  jobvite: {
    id: 'jobvite',
    displayName: 'Jobvite',
    allowedDomains: ['jobvite.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  workable: {
    id: 'workable',
    displayName: 'Workable',
    allowedDomains: ['workable.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  jazzhr: {
    id: 'jazzhr',
    displayName: 'JazzHR',
    allowedDomains: ['jazz.co', 'applytojob.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  breezyhr: {
    id: 'breezyhr',
    displayName: 'Breezy HR',
    allowedDomains: ['breezy.hr'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  recruitee: {
    id: 'recruitee',
    displayName: 'Recruitee',
    allowedDomains: ['recruitee.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  teamtailor: {
    id: 'teamtailor',
    displayName: 'Teamtailor',
    allowedDomains: ['teamtailor.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  pinpoint: {
    id: 'pinpoint',
    displayName: 'Pinpoint',
    allowedDomains: ['pinpointhq.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  rippling: {
    id: 'rippling',
    displayName: 'Rippling Recruiting',
    allowedDomains: ['rippling.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  comeet: {
    id: 'comeet',
    displayName: 'Comeet',
    allowedDomains: ['comeet.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  personio: {
    id: 'personio',
    displayName: 'Personio',
    allowedDomains: ['personio.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  'zoho-recruit': {
    id: 'zoho-recruit',
    displayName: 'Zoho Recruit',
    allowedDomains: ['zohorecruit.com', 'zoho.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  avature: {
    id: 'avature',
    displayName: 'Avature',
    allowedDomains: ['avature.net'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  phenom: {
    id: 'phenom',
    displayName: 'Phenom',
    allowedDomains: ['phenompeople.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  eightfold: {
    id: 'eightfold',
    displayName: 'Eightfold AI',
    allowedDomains: ['eightfold.ai'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  clearcompany: {
    id: 'clearcompany',
    displayName: 'ClearCompany',
    allowedDomains: ['clearcompany.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  dayforce: {
    id: 'dayforce',
    displayName: 'Dayforce',
    allowedDomains: ['dayforcehcm.com', 'dayforce.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  paylocity: {
    id: 'paylocity',
    displayName: 'Paylocity',
    allowedDomains: ['paylocity.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  paycom: {
    id: 'paycom',
    displayName: 'Paycom',
    allowedDomains: ['paycom.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  careerplug: {
    id: 'careerplug',
    displayName: 'CareerPlug',
    allowedDomains: ['careerplug.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  applicantpro: {
    id: 'applicantpro',
    displayName: 'ApplicantPro',
    allowedDomains: ['applicantpro.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  jobscore: {
    id: 'jobscore',
    displayName: 'JobScore',
    allowedDomains: ['jobscore.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  fountain: {
    id: 'fountain',
    displayName: 'Fountain',
    allowedDomains: ['fountain.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  workstream: {
    id: 'workstream',
    displayName: 'Workstream',
    allowedDomains: ['workstream.us'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  hireology: {
    id: 'hireology',
    displayName: 'Hireology',
    allowedDomains: ['hireology.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  bullhorn: {
    id: 'bullhorn',
    displayName: 'Bullhorn',
    allowedDomains: ['bullhorn.com'],
    capabilities: RECOGNIZED_ONLY_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  },
  custom: {
    id: 'custom',
    displayName: 'Employer-hosted application',
    allowedDomains: [],
    capabilities: GENERIC_MANUAL_CAPABILITIES,
    fieldSelectors: ['form input, form textarea, form select']
  }
};

export function isApplicationAdapterHost(hostValue: string, platformId?: string): boolean {
  const host = hostValue.trim().toLowerCase();
  if (!host || host.length > 253 || host.endsWith('.') || !/^[a-z0-9.-]+$/.test(host) || host.includes('..')) return false;
  if (platformId && !Object.hasOwn(APPLICATION_ADAPTER_REGISTRY, platformId)) return false;
  if (platformId === 'custom') {
    const belongsToRegisteredAdapter = Object.values(APPLICATION_ADAPTER_REGISTRY)
      .filter((adapter) => adapter.id !== 'custom')
      .some((adapter) => adapter.allowedDomains.some((domain) =>
        host === domain || host.endsWith('.' + domain)
      ));
    if (belongsToRegisteredAdapter ||
        [...CUSTOM_BLOCKED_HOSTS, 'example.com', 'example.net', 'example.org'].some((domain) => host === domain || host.endsWith('.' + domain))) return false;
    const normalized = normalizePublicHttpsUrl('https://' + host + '/');
    return Boolean(normalized && detectApplicationPlatform(normalized).category !== 'Job board');
  }
  const adapters = platformId
    ? [APPLICATION_ADAPTER_REGISTRY[platformId as ApplicationAdapterId]]
    : Object.values(APPLICATION_ADAPTER_REGISTRY).filter((adapter) => adapter.id !== 'custom');
  return adapters.some((adapter) => adapter.allowedDomains.some((domain) =>
    host === domain || host.endsWith('.' + domain)
  ));
}

export function resolveApplicationAdapterUrl(value: string | null | undefined): {
  adapter: ApplicationAdapterDefinition;
  url: string;
  host: string;
} | null {
  if (!value || value.length > 2048) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname.endsWith('.')) return null;
  const host = url.hostname.toLowerCase();
  const adapter = Object.values(APPLICATION_ADAPTER_REGISTRY).find((item) => isApplicationAdapterHost(host, item.id));
  if (!adapter) return null;
  const segments = url.pathname.split('/').filter(Boolean);
  if (adapter.id === 'greenhouse') {
    const embeddedApplication = segments.length === 2 && segments[0] === 'embed' && segments[1] === 'job_app';
    if (embeddedApplication) {
      const company = url.searchParams.get('for') ?? '';
      const token = url.searchParams.get('token') ?? '';
      if (!/^[a-z0-9-]{1,100}$/i.test(company) || !/^[a-zA-Z0-9_-]{1,100}$/.test(token)) return null;
    } else {
      const jobsIndex = segments.indexOf('jobs');
      if (jobsIndex < 1 || !segments[jobsIndex + 1]) return null;
    }
  } else if (['lever', 'ashby', 'smartrecruiters'].includes(adapter.id)) {
    if (segments.length < 2) return null;
  } else if (segments.length < 1) {
    return null;
  }
  url.hash = '';
  return { adapter, url: url.toString(), host };
}

export function resolveApplicationAdapterUrlFromCandidates(
  values: readonly (string | null | undefined)[],
  allowCustom = true
): { adapter: ApplicationAdapterDefinition; url: string; host: string } | null {
  const candidates = values.filter((value): value is string => Boolean(value));
  for (const value of candidates) {
    const resolved = resolveApplicationAdapterUrl(value);
    if (resolved && resolved.adapter.id !== 'custom') return resolved;
  }
  if (!allowCustom) return null;
  for (const value of candidates) {
    const resolved = resolveApplicationAdapterUrl(value);
    if (resolved?.adapter.id === 'custom') return resolved;
  }
  return null;
}

const DEFAULT_UPLOAD_SPEC: ApplicationAdapterUploadSpec = {
  maxFileBytes: 10 * 1024 * 1024,
  maxTotalBytes: 30 * 1024 * 1024,
  maxFileCount: 10,
  allowedExtensions: ['pdf', 'doc', 'docx', 'rtf', 'txt', 'odt', 'jpg', 'jpeg', 'png'],
  allowedMimeTypes: [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/rtf',
    'text/rtf',
    'text/plain',
    'application/vnd.oasis.opendocument.text',
    'image/jpeg',
    'image/png'
  ],
  confirmation: 'retained-input-or-rendered-item'
};

const GREENHOUSE_UPLOAD_SPEC: ApplicationAdapterUploadSpec = {
  ...DEFAULT_UPLOAD_SPEC,
  maxFileBytes: 100 * 1000 * 1000,
  maxTotalBytes: 100 * 1000 * 1000,
  confirmation: 'rendered-item-and-storage-evidence'
};

const API_SUBMISSION_PATH_PATTERNS: Partial<Record<ApplicationAdapterId, readonly string[]>> = {
  greenhouse: ['(?:^|/)(?:jobs/[^/]+/)?(?:apply|applications?|submit)(?:/|$)'],
  lever: ['(?:^|/)(?:apply|applications?|submission|submit)(?:/|$)'],
  ashby: ['(?:^|/)(?:apply|applications?|candidate-application|submit)(?:/|$)'],
  workday: ['(?:^|/)(?:jobapplication|applications?|apply|submit)(?:/|$)'],
  icims: ['(?:^|/)(?:apply|applications?|candidate-application|submit)(?:/|$)'],
  smartrecruiters: ['(?:^|/)(?:apply|applications?|candidate|submit)(?:/|$)']
};
const BLOCKED_API_SUBMISSION_PATH = /(?:^|\/)(?:uploads?|attachments?|files?|documents?|resumes?|storage|autosave|drafts?|profiles?|analytics|telemetry|tracking|events?|tokens?|auth|login|register)(?:\/|$)/i;

export function isApplicationAdapterApiSubmissionPath(platformId: ApplicationAdapterId, value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    const path = decodeURIComponent(url.pathname).toLowerCase();
    if (BLOCKED_API_SUBMISSION_PATH.test(path)) return false;
    const patterns = API_SUBMISSION_PATH_PATTERNS[platformId] ?? [];
    return patterns.some((pattern) => new RegExp(pattern, 'i').test(path));
  } catch {
    return false;
  }
}

const MANUAL_ONLY_SUBMISSION_SPEC: ApplicationAdapterSubmissionSpec = {
  nativeForm: { enabled: false, methods: ['POST'], encodings: ['multipart/form-data', 'application/x-www-form-urlencoded'] },
  api: { enabled: false, reason: 'This adapter is recognized for destination detection only. No verified serializer or employer response contract is available; submit manually.' },
  apiCapture: { enabled: false, methods: ['POST'], encodings: ['application/json', 'multipart/form-data', 'application/x-www-form-urlencoded'], maxRequests: 0, sameOriginOnly: true, exactRawBody: true, requiresSeparateUserAttestation: true, pathPatterns: [] },
  responseConfirmation: { status: 'manual-only', selectors: [], positiveText: [], negativeText: [], requiresManualVerificationWhenUncertain: true }
};
const PROVIDER_SPECIALIZED_SUBMISSION_SPEC: ApplicationAdapterSubmissionSpec = {
  nativeForm: { enabled: true, methods: ['POST'], encodings: ['multipart/form-data', 'application/x-www-form-urlencoded'] },
  api: { enabled: false, reason: 'A direct API serializer is not verified. The exploratory capture path is limited to one exact same-origin POST blocked before transmission and requires separate user attestation.' },
  apiCapture: { enabled: true, methods: ['POST'], encodings: ['application/json', 'multipart/form-data', 'application/x-www-form-urlencoded'], maxRequests: 1, sameOriginOnly: true, exactRawBody: true, requiresSeparateUserAttestation: true, pathPatterns: [] },
  responseConfirmation: { status: 'manual-only', selectors: [], positiveText: [], negativeText: [], requiresManualVerificationWhenUncertain: true }
};
export function getApplicationAdapterUploadSpec(platformId: ApplicationAdapterId): ApplicationAdapterUploadSpec {
  return platformId === 'greenhouse' ? GREENHOUSE_UPLOAD_SPEC : DEFAULT_UPLOAD_SPEC;
}
export function getApplicationAdapterSubmissionSpec(platformId: ApplicationAdapterId): ApplicationAdapterSubmissionSpec {
  if (getApplicationAdapterMaturity(platformId) !== 'provider-specialized') return MANUAL_ONLY_SUBMISSION_SPEC;
  const patterns = API_SUBMISSION_PATH_PATTERNS[platformId] ?? [];
  return {
    ...PROVIDER_SPECIALIZED_SUBMISSION_SPEC,
    apiCapture: { ...PROVIDER_SPECIALIZED_SUBMISSION_SPEC.apiCapture, enabled: patterns.length > 0, maxRequests: patterns.length ? 1 : 0, pathPatterns: patterns }
  };
}

export function isApplicationAdapterUploadFileAllowed(
  platformId: ApplicationAdapterId,
  filename: string,
  contentType: string
): boolean {
  const spec = getApplicationAdapterUploadSpec(platformId);
  const extension = filename.toLowerCase().split('.').at(-1) ?? '';
  const mime = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return spec.allowedExtensions.includes(extension) &&
    (!mime || mime === 'application/octet-stream' || spec.allowedMimeTypes.includes(mime));
}

function startsWithBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function containsAscii(bytes: Uint8Array, value: string): boolean {
  const encoded = new TextEncoder().encode(value);
  if (encoded.length > bytes.length) return false;
  for (let offset = 0; offset <= bytes.length - encoded.length; offset += 1) {
    if (encoded.every((byte, index) => bytes[offset + index] === byte)) return true;
  }
  return false;
}

export function isApplicationAdapterUploadContentAllowed(
  platformId: ApplicationAdapterId,
  filename: string,
  contentType: string,
  bytes: Uint8Array
): boolean {
  if (!bytes.length || !isApplicationAdapterUploadFileAllowed(platformId, filename, contentType)) return false;
  const extension = filename.toLowerCase().split('.').at(-1) ?? '';
  switch (extension) {
    case 'pdf': {
      const header = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(1024, bytes.length)));
      return header.includes('%PDF-');
    }
    case 'doc':
      return startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case 'docx':
      return startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) && containsAscii(bytes, '[Content_Types].xml');
    case 'odt':
      return startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) && containsAscii(bytes, 'mimetype');
    case 'rtf':
      return startsWithBytes(bytes, [0x7b, 0x5c, 0x72, 0x74, 0x66]);
    case 'txt':
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return !text.includes('\0');
      } catch {
        return false;
      }
    case 'jpg':
    case 'jpeg':
      return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
    case 'png':
      return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    default:
      return false;
  }
}

export function getApplicationAdapterFieldSelector(platformId: ApplicationAdapterId): string {
  const selectors = APPLICATION_ADAPTER_REGISTRY[platformId].fieldSelectors;
  return selectors.join(', ');
}
