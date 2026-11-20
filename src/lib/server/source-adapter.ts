import type { RemoteJob, SourceConfig, SourceFetchDiagnostics, SourceKind, SourceSearchOptions } from './sources.js';

export const SOURCE_ACCESS_TYPES = [
  'official_api',
  'licensed_feed',
  'public_feed',
  'public_page',
  'employer_ats',
  'manual'
] as const;
export type SourceAccessType = (typeof SOURCE_ACCESS_TYPES)[number];

export const SOURCE_JOB_CAPABILITIES = [
  'jobs.discover',
  'jobs.fetch_details',
  'jobs.store',
  'jobs.display'
] as const;
export type SourceJobCapability = (typeof SOURCE_JOB_CAPABILITIES)[number];

export const SOURCE_CAPABILITIES = [
  ...SOURCE_JOB_CAPABILITIES,
  'applications.open',
  'applications.browser_assist',
  'applications.autofill',
  'applications.attach_documents',
  'applications.screening_assist',
  'applications.submit'
] as const;
export type SourceCapability = (typeof SOURCE_CAPABILITIES)[number];

export const SOURCE_ACCESS_STATUSES = ['unreviewed', 'approved', 'restricted', 'revoked', 'expired'] as const;
export type SourceAccessStatus = (typeof SOURCE_ACCESS_STATUSES)[number];

export const SOURCE_PERMISSION_BASES = [
  'api_documentation',
  'terms_of_service',
  'partner_agreement',
  'written_authorization'
] as const;
export type SourcePermissionBasis = (typeof SOURCE_PERMISSION_BASES)[number];

export interface SourceAdapter {
  readonly kind: SourceKind;
  readonly label: string;
  readonly accessType: SourceAccessType;
  readonly endpointHost: string;
  readonly documentationUrl: string;
  readonly capabilities: readonly SourceJobCapability[];
  readonly defaultRequestsPerMinute: number;
  readonly maxPages: number;
  fetch(config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]>;
}
