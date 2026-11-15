import type { RemoteJob, SourceConfig, SourceFetchDiagnostics, SourceSearchOptions } from './sources.js';
import { normalizeJobDescription } from '#lib/job-content.js';
import { fetchApprovedSourceJson, fetchPublicPageJobs } from './public-pages.js';
import { fetchJazzHrJobs, fetchNeogovJobs } from './enterprise-feed-adapters.js';

type RecordValue = Record<string, unknown>;

function asRecord(value: unknown): RecordValue | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : null;
}

function asText(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function asUrl(value: unknown, base?: string): string | null {
  const text = asText(value);
  if (!text) return null;
  try {
    const url = base ? new URL(text, base) : new URL(text);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function listFrom(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const root = asRecord(payload);
  if (!root) return [];
  for (const key of ['jobs', 'data', 'items', 'results', 'result', 'JobOpenings', 'jobOpenings']) {
    const value = root[key];
    if (Array.isArray(value)) return value;
    const nested = asRecord(value);
    if (nested && Array.isArray(nested.items)) return nested.items;
  }
  return [];
}

function normaliseRecord(config: SourceConfig, item: unknown, fallbackId: string, base?: string): RemoteJob | null {
  const row = asRecord(item);
  if (!row) return null;
  const nested = asRecord(row.job) ?? asRecord(row.requisitionList) ?? row;
  const title = asText(nested.jobOpeningName) ?? asText(nested.jobTitle) ?? asText(nested.title)
    ?? asText(nested.ExternalTitle) ?? asText(nested.Title) ?? asText(nested.name);
  const id = asText(nested.id) ?? asText(nested.uuid) ?? asText(nested.jobId) ?? asText(nested.jobOpeningId)
    ?? asText(nested.Id) ?? asText(nested.RequisitionNumber) ?? asText(nested.requisitionNumber) ?? fallbackId;
  if (!title || !id) return null;
  const locationValue = nested.location ?? nested.locationName ?? nested.primaryLocation
    ?? nested.PrimaryLocation ?? nested.locations ?? nested.Location ?? nested.workLocation;
  const location = Array.isArray(locationValue)
    ? locationValue.map((value) => asText(asRecord(value)?.name ?? asRecord(value)?.label ?? asRecord(value)?.LocationName) ?? asText(value)).filter(Boolean).join(', ')
    : asText(asRecord(locationValue)?.name ?? asRecord(locationValue)?.label ?? asRecord(locationValue)?.LocationName)
      ?? ([asText(asRecord(locationValue)?.city), asText(asRecord(locationValue)?.state)].filter(Boolean).join(', ') || asText(locationValue));
  const description = asText(nested.jobDescription) ?? asText(nested.description)
    ?? asText(nested.ExternalDescription) ?? asText(nested.externalDescription) ?? asText(nested.Description);
  const url = asUrl(nested.jobUrl, base) ?? asUrl(nested.applyUrl, base)
    ?? asUrl(nested.ExternalApplyURL, base) ?? asUrl(nested.externalUrl, base) ?? asUrl(nested.url, base)
    ?? (base && id ? asUrl((base.endsWith('/') ? base : base + '/') + encodeURIComponent(id), undefined) : null);
  const posted = asText(nested.postedDate) ?? asText(nested.postingDate) ?? asText(nested.PostingDate)
    ?? asText(nested.createdAt) ?? asText(nested.updatedAt);
  const employment = asText(nested.employmentStatus) ?? asText(nested.employmentStatusLabel) ?? asText(nested.employmentType)
    ?? asText(nested.workType) ?? asText(nested.EmploymentType);
  const lowerEmployment = employment?.toLowerCase() ?? '';
  return {
    sourceJobId: id,
    title: title.slice(0, 500),
    employerName: asText(nested.companyName) ?? asText(nested.company) ?? config.displayName,
    locationText: location || null,
    employmentType: /full/.test(lowerEmployment) ? 'fulltime'
      : /part/.test(lowerEmployment) ? 'parttime'
        : /contract/.test(lowerEmployment) ? 'contract'
          : /intern/.test(lowerEmployment) ? 'internship' : null,
    employmentRelationship: /contract/.test(lowerEmployment) ? 'contract' : null,
    workArrangement: nested.isRemote === true || /remote/i.test(location ?? '') ? 'remote' : /hybrid/i.test(location ?? '') ? 'hybrid' : null,
    descriptionText: normalizeJobDescription(description),
    postedAt: posted,
    sourceUrl: url,
    applyUrl: url
  };
}

export async function fetchBambooHR(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (!board.hostname.endsWith('.bamboohr.com')) throw new Error('BambooHR source must use the employer’s bamboohr.com careers host.');
  const items = listFrom(await fetchApprovedSourceJson(config, new URL('/careers/list', board.origin).toString()));
  if (items.length > 2000) throw new Error('BambooHR returned more than 2,000 postings.');
  if (diagnostics) diagnostics.recordsSeen += items.length;
  return items.flatMap((item, index) => {
    const job = normaliseRecord(config, item, String(index), board.origin);
    if (!job && diagnostics) diagnostics.recordsRejected++;
    return job ? [job] : [];
  });
}

export function mergeRipplingJobRows(
  config: SourceConfig,
  items: unknown[],
  jobsBaseUrl: string,
  diagnostics?: SourceFetchDiagnostics
): RemoteJob[] {
  if (items.length > 5000) throw new Error('Rippling returned more than 5,000 postings.');
  if (diagnostics) diagnostics.recordsSeen += items.length;
  const jobs = new Map<string, RemoteJob>();
  for (let index = 0; index < items.length; index++) {
    const job = normaliseRecord(config, items[index], String(index), jobsBaseUrl);
    if (!job) {
      if (diagnostics) diagnostics.recordsRejected++;
      continue;
    }
    const existing = jobs.get(job.sourceJobId);
    if (!existing) {
      jobs.set(job.sourceJobId, job);
      continue;
    }
    if (diagnostics) diagnostics.recordsDeduplicated++;
    const locations = [...new Set([...(existing.locationText ?? '').split(' · '), ...(job.locationText ?? '').split(' · ')].map((value) => value.trim()).filter(Boolean))];
    existing.locationText = locations.length ? locations.join(' · ') : null;
    if (job.workArrangement === 'remote' || job.workArrangement === 'hybrid') existing.workArrangement = job.workArrangement;
    if (!existing.sourceUrl && job.sourceUrl) existing.sourceUrl = job.sourceUrl;
    if (!existing.applyUrl && job.applyUrl) existing.applyUrl = job.applyUrl;
  }
  return [...jobs.values()];
}

export async function fetchRippling(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (board.hostname !== 'ats.rippling.com') throw new Error('Rippling source must use ats.rippling.com.');
  const slug = board.pathname.split('/').filter(Boolean)[0];
  if (!slug || !/^[a-z0-9_-]{2,100}$/i.test(slug)) throw new Error('Rippling board URL does not contain a valid board identifier.');
  const endpoint = new URL('https://api.rippling.com/platform/api/ats/v1/board/' + encodeURIComponent(slug) + '/jobs');
  const items = listFrom(await fetchApprovedSourceJson(config, endpoint.toString()));
  return mergeRipplingJobRows(config, items, board.origin + '/' + slug + '/jobs', diagnostics);
}

export function fetchOracleRecruiting(config: SourceConfig, options: SourceSearchOptions, _diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchPublicPageJobs(config, options);
}

export function fetchJazzHR(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchJazzHrJobs(config, diagnostics);
}
export function fetchPaylocity(config: SourceConfig, options: SourceSearchOptions, _diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchPublicPageJobs(config, options);
}
export function fetchUKG(config: SourceConfig, options: SourceSearchOptions, _diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchPublicPageJobs(config, options);
}
export function fetchSuccessFactors(config: SourceConfig, options: SourceSearchOptions, _diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchPublicPageJobs(config, options);
}
export function fetchICIMS(config: SourceConfig, options: SourceSearchOptions, _diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchPublicPageJobs(config, options);
}
export function fetchNEOGOV(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchNeogovJobs(config, diagnostics);
}
