import type { RemoteJob, SourceConfig, SourceFetchDiagnostics, SourceSearchOptions } from './sources.js';
import { normalizeJobDescription } from '#lib/job-content.js';
import { fetchJsonWithCache } from './source-http-cache.js';
import { fetchPublicPageJobs } from './public-pages.js';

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
  for (const key of ['jobs', 'data', 'items', 'results', 'JobOpenings', 'jobOpenings']) {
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
  const id = asText(nested.id) ?? asText(nested.jobId) ?? asText(nested.jobOpeningId)
    ?? asText(nested.Id) ?? asText(nested.RequisitionNumber) ?? asText(nested.requisitionNumber) ?? fallbackId;
  if (!title || !id) return null;
  const locationValue = nested.location ?? nested.locationName ?? nested.primaryLocation
    ?? nested.PrimaryLocation ?? nested.locations ?? nested.Location;
  const location = Array.isArray(locationValue)
    ? locationValue.map((value) => asText(asRecord(value)?.name ?? asRecord(value)?.LocationName) ?? asText(value)).filter(Boolean).join(', ')
    : asText(asRecord(locationValue)?.name ?? asRecord(locationValue)?.LocationName ?? locationValue);
  const description = asText(nested.jobDescription) ?? asText(nested.description)
    ?? asText(nested.ExternalDescription) ?? asText(nested.externalDescription) ?? asText(nested.Description);
  const url = asUrl(nested.jobUrl, base) ?? asUrl(nested.applyUrl, base)
    ?? asUrl(nested.ExternalApplyURL, base) ?? asUrl(nested.externalUrl, base) ?? asUrl(nested.url, base);
  const posted = asText(nested.postedDate) ?? asText(nested.postingDate) ?? asText(nested.PostingDate)
    ?? asText(nested.createdAt) ?? asText(nested.updatedAt);
  const employment = asText(nested.employmentStatus) ?? asText(nested.employmentType)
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
    workArrangement: /remote/i.test(location ?? '') ? 'remote' : /hybrid/i.test(location ?? '') ? 'hybrid' : null,
    descriptionText: normalizeJobDescription(description),
    postedAt: posted,
    sourceUrl: url,
    applyUrl: url
  };
}

async function requestJson(url: URL): Promise<unknown> {
  return fetchJsonWithCache(url, { errorLabel: 'provider', maxResponseBytes: 5 * 1024 * 1024 });
}

export async function fetchBambooHR(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (!board.hostname.endsWith('.bamboohr.com')) throw new Error('BambooHR source must use the employer’s bamboohr.com careers host.');
  const items = listFrom(await requestJson(new URL('/careers/list', board.origin)));
  if (items.length > 2000) throw new Error('BambooHR returned more than 2,000 postings.');
  if (diagnostics) diagnostics.recordsSeen += items.length;
  return items.flatMap((item, index) => {
    const job = normaliseRecord(config, item, String(index), board.origin);
    if (!job && diagnostics) diagnostics.recordsRejected++;
    return job ? [job] : [];
  });
}

export async function fetchRippling(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (board.hostname !== 'ats.rippling.com') throw new Error('Rippling source must use ats.rippling.com.');
  const slug = board.pathname.split('/').filter(Boolean)[0];
  if (!slug || !/^[a-z0-9_-]{2,100}$/i.test(slug)) throw new Error('Rippling board URL does not contain a valid board identifier.');
  const endpoint = new URL('https://api.rippling.com/platform/api/ats/v1/board/' + encodeURIComponent(slug) + '/jobs');
  const items = listFrom(await requestJson(endpoint));
  if (items.length > 5000) throw new Error('Rippling returned more than 5,000 postings.');
  if (diagnostics) diagnostics.recordsSeen += items.length;
  return items.flatMap((item, index) => {
    const job = normaliseRecord(config, item, String(index), board.origin + '/' + slug + '/jobs');
    if (!job && diagnostics) diagnostics.recordsRejected++;
    return job ? [job] : [];
  });
}

export async function fetchOracleRecruiting(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (!board.hostname.endsWith('.oraclecloud.com')) throw new Error('Oracle Recruiting source must use an oraclecloud.com Candidate Experience host.');
  const match = /\/sites\/([a-z0-9_-]+)/i.exec(board.pathname);
  if (!match?.[1]) throw new Error('Oracle Recruiting URL must include its Candidate Experience site identifier.');
  const jobs = new Map<string, RemoteJob>();
  for (let offset = 0; offset < 1000; offset += 200) {
    const endpoint = new URL('/hcmRestApi/resources/latest/recruitingCEJobRequisitions', board.origin);
    endpoint.searchParams.set('onlyData', 'true');
    endpoint.searchParams.set('expand', 'requisitionList.secondaryLocations');
    endpoint.searchParams.set('finder', 'findReqs;siteNumber=' + match[1]);
    endpoint.searchParams.set('limit', '200');
    endpoint.searchParams.set('offset', String(offset));
    endpoint.searchParams.set('sortBy', 'POSTING_DATES_DESC');
    const items = listFrom(await requestJson(endpoint));
    if (diagnostics) diagnostics.recordsSeen += items.length;
    for (let index = 0; index < items.length; index++) {
      const outer = asRecord(items[index]);
      const records = outer && Array.isArray(outer.requisitionList) ? outer.requisitionList : [items[index]];
      for (const record of records) {
        const job = normaliseRecord(config, record, String(offset + index), board.origin);
        if (!job) {
          if (diagnostics) diagnostics.recordsRejected++;
          continue;
        }
        if (jobs.has(job.sourceJobId)) {
          if (diagnostics) diagnostics.recordsDeduplicated++;
        } else jobs.set(job.sourceJobId, job);
      }
    }
    if (items.length < 200) break;
  }
  return [...jobs.values()];
}

export function fetchJazzHR(config: SourceConfig, options: SourceSearchOptions, _diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchPublicPageJobs(config, options);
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
export function fetchNEOGOV(config: SourceConfig, options: SourceSearchOptions, _diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchPublicPageJobs(config, options);
}
