import { z } from 'zod';
import { APPLICATION_ADAPTER_CAPABILITIES, APPLICATION_ADAPTER_IDS } from './application-adapters.js';

export const APPLICATION_PROFILE_FIELDS = [
  'fullName','firstName','middleName','middleInitial','lastName','nameSuffix','email','phone','phoneCountry','phoneExtension',
  'location','city','cityState','state','postalCode','country','linkedinUrl','githubUrl','portfolioUrl',
  'profileSummary','skillsSummary','experienceSummary','educationSummary','certificationsSummary','projectsSummary',
  'volunteerSummary','awardsSummary','languagesSummary','employer','jobTitle','experienceStartDate',
  'experienceEndDate','experienceDescription','experienceCurrent','educationInstitution','educationDegree',
  'educationField','educationStartDate','educationEndDate','educationGraduationDate','educationGpa'
] as const;
export type ApplicationProfileField = typeof APPLICATION_PROFILE_FIELDS[number];

const hostSchema = z.string().trim().min(3).max(253).regex(
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))+$/i
);
const selectorSchema = z.string().trim().min(1).max(180).regex(
  /^(?:form|#[A-Za-z][A-Za-z0-9_:-]{0,80}|\.[A-Za-z][A-Za-z0-9_-]{0,80}|\[[A-Za-z][A-Za-z0-9_:-]*(?:=(?:"[A-Za-z0-9 _.-]{1,80}"|'[A-Za-z0-9 _.-]{1,80}'))?\])$/
);
const pathTemplateSchema = z.string().trim().min(1).max(240)
  .regex(/^(?:\/[A-Za-z0-9._~{}-]+)+\/?$/)
  .refine((value) => !value.includes('..') && !value.includes('//') &&
    [...value.matchAll(/\{([^}]+)\}/g)].every((match) => {
      const parameter = match[1];
      return parameter === 'jobId' || parameter === 'jobSlug';
    }) &&
    !/\{[^}]*$|\}[^/]/.test(value));

export const ApplicationAdapterMappingConfigSchema = z.object({
  version: z.literal(1),
  landingPage: z.object({
    sourceHost: hostSchema.nullable(),
    sourcePathPrefix: z.string().max(160).regex(/^(?:\/[A-Za-z0-9._~/-]*)?$/).refine((value) => !value.includes('..') && !value.includes('//')),
    targetHost: hostSchema.nullable(),
    jobIdQueryParameter: z.string().max(64).regex(/^[A-Za-z][A-Za-z0-9_-]*$/).nullable(),
    jobIdPathSegmentIndex: z.number().int().min(0).max(20).nullable(),
    jobSlugPathSegmentIndex: z.number().int().min(0).max(20).nullable(),
    applyLinkLabels: z.array(z.string().trim().min(1).max(80)).max(16),
    applyLinkSelectors: z.array(selectorSchema).max(12),
    applicationFormSelectors: z.array(selectorSchema).max(12),
    applicationPathTemplate: pathTemplateSchema.nullable()
  }).strict(),
  fieldMappings: z.array(z.object({
    attribute: z.enum(['name','id','autocomplete','dataAutomationId','dataTestId','dataTest','dataQa','dataFieldId','ariaLabel','placeholder']),
    value: z.string().trim().min(1).max(120),
    profileField: z.enum(APPLICATION_PROFILE_FIELDS)
  }).strict()).max(80)
}).strict().superRefine((value, context) => {
  const keys = value.fieldMappings.map((mapping) => mapping.attribute + ':' + mapping.value.toLowerCase());
  if (new Set(keys).size !== keys.length) {
    context.addIssue({ code: 'custom', path: ['fieldMappings'], message: 'Employer field mappings must use unique control identities.' });
  }
});

export type ApplicationAdapterMappingConfig = z.infer<typeof ApplicationAdapterMappingConfigSchema>;
type ApplicationAdapterMappingAttribute = ApplicationAdapterMappingConfig['fieldMappings'][number]['attribute'];
export type ApplicationAdapterControlAttributes = Readonly<Partial<Record<ApplicationAdapterMappingAttribute, string>>>;

export const ApplicationAdapterInputSchema = z.object({
  platformId: z.enum(APPLICATION_ADAPTER_IDS),
  employerName: z.string().trim().min(1).max(160),
  host: z.string().trim().min(1).max(253),
  evidenceUrl: z.string().url().max(2048).nullable().optional(),
  permissionNotes: z.string().max(2000).nullable().optional(),
  mappingConfig: ApplicationAdapterMappingConfigSchema.optional(),
  capabilities: z.array(z.enum(APPLICATION_ADAPTER_CAPABILITIES)).max(APPLICATION_ADAPTER_CAPABILITIES.length),
  inheritPermissionDefaults: z.boolean().optional(),
  permissionConfirmed: z.boolean(),
  maxDailySubmissions: z.number().int().min(1).max(25).optional(),
  maxConcurrency: z.number().int().min(1).max(2).optional()
}).strict();

export const DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG: ApplicationAdapterMappingConfig = {
  version: 1,
  landingPage: {
    sourceHost: null, sourcePathPrefix: '', targetHost: null, jobIdQueryParameter: null,
    jobIdPathSegmentIndex: null, jobSlugPathSegmentIndex: null,
    applyLinkLabels: ['apply','apply now','apply for this job','submit application'],
    applyLinkSelectors: [], applicationFormSelectors: [], applicationPathTemplate: null
  },
  fieldMappings: []
};

export function parseStoredApplicationAdapterMappingConfig(value: unknown): ApplicationAdapterMappingConfig {
  if (typeof value !== 'string' || value.length > 32_000) return DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG;
  try {
    const result = ApplicationAdapterMappingConfigSchema.safeParse(JSON.parse(value) as unknown);
    if (!result.success) return DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG;
    const keys = result.data.fieldMappings.map((mapping) => mapping.attribute + ':' + mapping.value.toLowerCase());
    return new Set(keys).size === keys.length ? result.data : DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG;
  } catch {
    return DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG;
  }
}

const sensitiveControl = /\b(work authorization|authorized to work|authorised to work|eligibility|sponsorship|visa|citizenship|race|ethnicity|gender|sex|pronoun|disability|veteran|military|religion|date of birth|social security|ssn|criminal|background check|salary|compensation|pay expectation|notice period|emergency|reference|attestation|consent|legal declaration|accommodation|relocation|password|resume|cover letter|upload)\b/i;
export function resolveConfiguredProfileField(control: ApplicationAdapterControlAttributes, config: ApplicationAdapterMappingConfig, label: string): ApplicationProfileField | null {
  if (sensitiveControl.test(label)) return null;
  const matches = config.fieldMappings.filter((mapping) => {
    const actual = control[mapping.attribute];
    return typeof actual === 'string' && actual.trim().toLowerCase() === mapping.value.toLowerCase();
  });
  const match = matches[0];
  return matches.length === 1 && match ? match.profileField : null;
}

export function resolveConfiguredEmployerApplicationLandingUrl(input: {
  sourceUrl: string; sourceHost: string; targetHost: string;
  config: ApplicationAdapterMappingConfig; isAllowedTargetHost(host: string): boolean;
}): string | null {
  const mapping = input.config.landingPage;
  if (!mapping.applicationPathTemplate || mapping.sourceHost?.toLowerCase() !== input.sourceHost.toLowerCase() ||
      mapping.targetHost?.toLowerCase() !== input.targetHost.toLowerCase() || !input.isAllowedTargetHost(input.targetHost)) return null;
  let source: URL;
  try { source = new URL(input.sourceUrl); } catch { return null; }
  if (source.protocol !== 'https:' || source.hostname.toLowerCase() !== input.sourceHost.toLowerCase() ||
      source.username || source.password || source.port ||
      !(mapping.sourcePathPrefix
        ? source.pathname === mapping.sourcePathPrefix || source.pathname.startsWith(mapping.sourcePathPrefix.replace(/\/$/, '') + '/')
        : source.pathname.startsWith('/'))) return null;
  const segments = source.pathname.split('/').filter(Boolean).map((segment) => {
    try { return decodeURIComponent(segment); } catch { return ''; }
  });
  const jobId = mapping.jobIdQueryParameter ? source.searchParams.get(mapping.jobIdQueryParameter) :
    mapping.jobIdPathSegmentIndex === null ? null : segments[mapping.jobIdPathSegmentIndex] ?? null;
  const jobSlug = mapping.jobSlugPathSegmentIndex === null ? null : segments[mapping.jobSlugPathSegmentIndex] ?? null;
  if ((jobId !== null && !/^[a-z0-9_-]{1,100}$/i.test(jobId)) || (jobSlug !== null && !/^[a-z0-9_-]{1,100}$/i.test(jobSlug))) return null;
  if ((mapping.applicationPathTemplate.includes('{jobId}') && !jobId) ||
      (mapping.applicationPathTemplate.includes('{jobSlug}') && !jobSlug)) return null;
  const path = mapping.applicationPathTemplate.replaceAll('{jobId}', encodeURIComponent(jobId ?? ''))
    .replaceAll('{jobSlug}', encodeURIComponent(jobSlug ?? ''));
  let target: URL;
  try { target = new URL(path, 'https://' + input.targetHost); } catch { return null; }
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== input.targetHost.toLowerCase() ||
      target.username || target.password || target.port || target.search || target.hash) return null;
  return target.toString();
}
