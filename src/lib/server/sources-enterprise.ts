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
          : /intern/.test(lowerEmployment) ? 'internship'
            : /temporary|seasonal|casual/.test(lowerEmployment) ? 'temporary' : null,
    employmentRelationship: /contract/.test(lowerEmployment) ? 'contract'
      : /temporary|seasonal|casual/.test(lowerEmployment) ? 'temporary' : null,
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
export function parsePaylocityJobFeed(
  config: SourceConfig,
  payload: unknown,
  diagnostics?: SourceFetchDiagnostics
): RemoteJob[] {
  const root = asRecord(payload);
  const items = Array.isArray(root?.jobs) ? root.jobs : [];
  if (items.length > 5000) throw new Error('Paylocity returned more than 5,000 published jobs.');
  if (diagnostics) diagnostics.recordsSeen += items.length;
  const displayName = asText(root?.displayName) ?? config.displayName;
  const jobs = new Map<string, RemoteJob>();
  for (const [index, item] of items.entries()) {
    const row = asRecord(item);
    if (!row) {
      if (diagnostics) diagnostics.recordsRejected++;
      continue;
    }
    const id = asText(row.jobId) ?? asText(row.JobId) ?? asText(row.id);
    const title = asText(row.title) ?? asText(row.Title);
    if (!id || !title) {
      if (diagnostics) diagnostics.recordsRejected++;
      continue;
    }
    const location = asRecord(row.jobLocation) ?? asRecord(row.JobLocation);
    const displayLocation = asText(location?.locationDisplayName) ?? asText(location?.name);
    const postalLocation = [asText(location?.city), asText(location?.state), asText(location?.zip)].filter(Boolean).join(', ');
    const locationText = [...new Set([displayLocation, postalLocation].filter(Boolean))].join(' — ');
    const applyUrl = asUrl(row.applyUrl ?? row.ApplyUrl);
    const displayUrl = asUrl(row.displayUrl ?? row.DisplayUrl);
    const typeValues = Array.isArray(row.jobTypesArray) ? row.jobTypesArray.map(asText).filter(Boolean)
      : asText(row.jobTypes ?? row.JobTypes)?.split(',').map((value) => value.trim()).filter(Boolean) ?? [];
    const descriptionParts = [
      asText(row.description ?? row.Description),
      asText(row.requirements ?? row.Requirements),
      asText(row.salaryDescription ?? row.SalaryDescription) ? 'Pay: ' + asText(row.salaryDescription ?? row.SalaryDescription) : null
    ].filter(Boolean);
    const mapped = normaliseRecord(config, {
      id,
      title,
      companyName: displayName,
      location: locationText,
      description: descriptionParts.join('\\n\\n'),
      postedDate: row.publishedDate ?? row.PublishedDate ?? row.createdUtc ?? row.CreatedUtc,
      employmentType: typeValues.join(', '),
      jobUrl: displayUrl ?? applyUrl,
      applyUrl
    }, id, 'https://recruiting.paylocity.com');
    if (!mapped) {
      if (diagnostics) diagnostics.recordsRejected++;
      continue;
    }
    mapped.sourceUrl = displayUrl ?? applyUrl;
    mapped.applyUrl = applyUrl ?? displayUrl;
    const prior = jobs.get(id);
    if (prior) {
      if (diagnostics) diagnostics.recordsDeduplicated++;
      continue;
    }
    jobs.set(id, mapped);
  }
  return [...jobs.values()];
}

export async function fetchPaylocity(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (board.hostname !== 'recruiting.paylocity.com') throw new Error('Paylocity source must use recruiting.paylocity.com.');
  const match = /^\/recruiting\/jobs\/All\/([a-z0-9-]{6,100})(?:\/|$)/i.exec(board.pathname);
  if (!match?.[1]) throw new Error('Paylocity source must include its employer job-feed GUID.');
  const endpoint = new URL('/recruiting/v2/api/feed/jobs/' + encodeURIComponent(match[1]), board.origin);
  const payload = await fetchApprovedSourceJson(config, endpoint.toString());
  return parsePaylocityJobFeed(config, payload, diagnostics);
}

export function countUkgSearchRows(payload: unknown): number {
  if (Array.isArray(payload)) return payload.length;
  const root = asRecord(payload);
  for (const key of ['Opportunities', 'opportunities', 'results', 'Results', 'data']) {
    if (Array.isArray(root?.[key])) return (root[key] as unknown[]).length;
  }
  return 0;
}

export function parseUkgSearchResults(
  config: SourceConfig,
  payload: unknown,
  companyCode: string,
  boardId: string,
  boardOrigin: string,
  diagnostics?: SourceFetchDiagnostics
): RemoteJob[] {
  const root = asRecord(payload);
  const items = Array.isArray(payload) ? payload
    : Array.isArray(root?.Opportunities) ? root.Opportunities
      : Array.isArray(root?.opportunities) ? root.opportunities
        : Array.isArray(root?.results) ? root.results
          : Array.isArray(root?.Results) ? root.Results
            : Array.isArray(root?.data) ? root.data : [];
  if (items.length > 50) throw new Error('UKG returned more than the requested 50 postings.');
  if (diagnostics) diagnostics.recordsSeen += items.length;
  return items.flatMap((item) => {
    const row = asRecord(item);
    if (!row) {
      if (diagnostics) diagnostics.recordsRejected++;
      return [];
    }
    const id = asText(row.Id) ?? asText(row.OpportunityId) ?? asText(row.RequisitionNumber) ?? asText(row.id);
    const title = asText(row.Title) ?? asText(row.JobTitle) ?? asText(row.title);
    if (!id || !title) {
      if (diagnostics) diagnostics.recordsRejected++;
      return [];
    }
    const detailUrl = new URL('/' + encodeURIComponent(companyCode) + '/JobBoard/' + encodeURIComponent(boardId) + '/OpportunityDetail', boardOrigin);
    detailUrl.searchParams.set('opportunityId', id);
    const job = normaliseRecord(config, {
      ...row, id, title,
      jobUrl: asText(row.OpportunityDetailUrl) ?? detailUrl.toString(),
      postedDate: asText(row.PostedDate) ?? asText(row.PostingDate),
      location: row.PrimaryLocation ?? row.Location ?? row.location
    }, id, boardOrigin);
    return job ? [job] : [];
  });
}

export async function fetchUKG(config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  const segments = board.pathname.split('/').filter(Boolean);
  const boardIndex = segments.findIndex((segment) => segment.toLowerCase() === 'jobboard');
  const companyCode = segments[0];
  const boardId = boardIndex >= 0 ? segments[boardIndex + 1] : null;
  if (!companyCode || !boardId || !/^[a-z0-9_-]{3,80}$/i.test(companyCode) || !/^[a-f0-9-]{12,64}$/i.test(boardId)) {
    throw new Error('UKG source must include a company code and JobBoard identifier.');
  }
  const endpoint = new URL('/' + encodeURIComponent(companyCode) + '/JobBoard/' + encodeURIComponent(boardId) + '/JobBoardView/LoadSearchResults', board.origin);
  const jobs = new Map<string, RemoteJob>();
  for (let page = 0; page < 10; page++) {
    const payload = await fetchApprovedSourceJson(config, endpoint.toString(), 'POST', JSON.stringify({
      opportunitySearch: {
        Top: 50,
        Skip: page * 50,
        QueryString: options.searchQuery.slice(0, 100),
        OrderBy: [{ Value: 'postedDateDesc', PropertyName: 'PostedDate', Ascending: false }]
      }
    }));
    const rawCount = countUkgSearchRows(payload);
    const mapped = parseUkgSearchResults(config, payload, companyCode, boardId, board.origin, diagnostics);
    for (const job of mapped) {
      const existing = jobs.get(job.sourceJobId);
      if (existing) {
        if (diagnostics) diagnostics.recordsDeduplicated++;
        const locations = [...new Set([...(existing.locationText ?? '').split(' · '), ...(job.locationText ?? '').split(' · ')].map((value) => value.trim()).filter(Boolean))];
        existing.locationText = locations.length ? locations.join(' · ') : null;
        continue;
      }
      jobs.set(job.sourceJobId, job);
    }
    if (rawCount < 50) break;
  }
  return [...jobs.values()];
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
