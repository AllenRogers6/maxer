import type { RemoteJob, SourceConfig, SourceFetchDiagnostics, SourceSearchOptions } from './sources.js';
import { normalizeJobDescription } from '#lib/job-content.js';
import { fetchApprovedSourceHtmlPages, fetchApprovedSourceJson, fetchApprovedSourceJsonPages } from './public-pages.js';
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


function decodeCareerHtml(value: string): string {
  return value.replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_match, digits: string) => {
      const code = Number(digits);
      return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([\da-f]+);/gi, (_match, digits: string) => {
      const code = Number.parseInt(digits, 16);
      return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function careerHtmlText(value: string): string {
  return decodeCareerHtml(value
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|td|dd|dt|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function careerCardContext(html: string, index: number): string {
  const prefix = html.slice(0, index);
  const stack: Array<{ tag: string; start: number; attributes: string }> = [];
  const tagPattern = /<\/?(li|tr|article|div)\b([^>]*)>/gi;
  for (const match of prefix.matchAll(tagPattern)) {
    const tag = (match[1] ?? '').toLowerCase();
    if (match[0].startsWith('</')) {
      const stackIndex = stack.map((item) => item.tag).lastIndexOf(tag);
      if (stackIndex >= 0) stack.splice(stackIndex);
    } else if (!/\/\s*>$/.test(match[0])) {
      stack.push({ tag, start: match.index ?? 0, attributes: match[2] ?? '' });
    }
  }
  const selected = [...stack].reverse().find((item) =>
    item.tag === 'li' || item.tag === 'tr' || item.tag === 'article'
  ) ?? [...stack].reverse().find((item) =>
    item.tag === 'div' && /class\s*=\s*["'][^"']*(?:job|result|card|listing)[^"']*["']/i.test(item.attributes)
  ) ?? [...stack].reverse().find((item) => item.tag === 'div');
  if (!selected) return html.slice(Math.max(0, index - 1200), Math.min(html.length, index + 1600));
  const elementPattern = new RegExp('</?' + selected.tag + '\\b[^>]*>', 'gi');
  elementPattern.lastIndex = 0;
  let depth = 0;
  let end = html.length;
  for (const match of html.slice(selected.start).matchAll(elementPattern)) {
    if (match[0].startsWith('</')) depth--;
    else if (!/\/\s*>$/.test(match[0])) depth++;
    if (depth === 0 && match.index !== undefined) {
      end = selected.start + match.index + match[0].length;
      break;
    }
  }
  return html.slice(selected.start, end);
}
function careerCardField(html: string, names: RegExp): string | null {
  const pairs = [...html.matchAll(/<(?:dt|th|label)\b[^>]*>([\s\S]*?)<\/(?:dt|th|label)\s*>\s*<(?:dd|td|span|div)\b[^>]*>([\s\S]*?)<\/(?:dd|td|span|div)\s*>/gi)];
  for (const pair of pairs) {
    if (names.test(careerHtmlText(pair[1] ?? ''))) {
      const value = careerHtmlText(pair[2] ?? '');
      if (value) return value;
    }
  }
  const elements = [...html.matchAll(/<([a-z][\w:-]*)\b([^>]*class\s*=\s*["'][^"']*(?:job-)?(?:location|employment|work-type|remote)[^"']*["'][^>]*)>([\s\S]*?)<\/\1\s*>/gi)];
  for (const element of elements) {
    if (names.test(element[2] ?? '')) {
      const value = careerHtmlText(element[3] ?? '');
      if (value) return value;
    }
  }
  return null;
}

function sameBoardUrl(value: string, baseUrl: string): string | null {
  const safe = asUrl(value, baseUrl);
  if (!safe) return null;
  try {
    return new URL(safe).hostname.toLowerCase() === new URL(baseUrl).hostname.toLowerCase() ? safe : null;
  } catch {
    return null;
  }
}

function nextCareerPage(html: string, baseUrl: string): string | null {
  const links = [
    ...[...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)].map((match) => ({
      attributes: match[1] ?? '',
      text: careerHtmlText(match[2] ?? '')
    })),
    ...[...html.matchAll(/<link\b([^>]*)>/gi)].map((match) => ({
      attributes: match[1] ?? '',
      text: ''
    }))
  ];
  for (const link of links) {
    const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(link.attributes)?.[1] ?? '';
    const label = /\baria-label\s*=\s*["']([^"']+)["']/i.exec(link.attributes)?.[1]
      ?? /\btitle\s*=\s*["']([^"']+)["']/i.exec(link.attributes)?.[1] ?? '';
    if (!/(?:^|\s)next(?:\s|$)/i.test(rel) && !/next/i.test(label) && !/^\s*(?:next|›|»|→)\s*$/i.test(link.text)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(link.attributes)?.[1];
    if (!href) continue;
    const candidate = sameBoardUrl(decodeCareerHtml(href), baseUrl);
    if (candidate) return candidate;
  }
  return null;
}

function employmentKind(value: string | null): string | null {
  const text = value?.toLowerCase().replace(/[_-]+/g, ' ') ?? '';
  if (/full[\s-]?time/.test(text)) return 'fulltime';
  if (/part[\s-]?time/.test(text)) return 'parttime';
  if (/intern/.test(text)) return 'internship';
  if (/contract|freelance/.test(text)) return 'contract';
  if (/temporary|seasonal|casual/.test(text)) return 'temporary';
  return null;
}

function arrangementKind(value: string | null): string | null {
  const text = value?.toLowerCase() ?? '';
  if (/remote|telecommut/.test(text)) return 'remote';
  if (/hybrid/.test(text)) return 'hybrid';
  if (/on[ -]?site|onsite/.test(text)) return 'onsite';
  return null;
}

function postedDate(value: unknown): string | null {
  const text = asText(value);
  if (!text) return null;
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : text;
}

function oracleRequisitionRows(payload: unknown): { rows: RecordValue[]; page: RecordValue } {
  const root = asRecord(payload);
  if (!root) return { rows: [], page: {} };
  const items = Array.isArray(root.items) ? root.items : [];
  const blocks = items.map(asRecord).filter((item): item is RecordValue => Boolean(item));
  const nestedRows = blocks.flatMap((block) =>
    Array.isArray(block.requisitionList) ? block.requisitionList : []
  );
  const rows = nestedRows.length
    ? nestedRows.map(asRecord).filter((row): row is RecordValue => Boolean(row))
    : blocks.filter((row) => asText(row.Id) || asText(row.RequisitionId));
  return { rows, page: root };
}

export function parseOracleRecruitingJobs(
  config: SourceConfig,
  payload: unknown,
  siteNumber: string,
  language: string,
  boardOrigin: string,
  diagnostics?: SourceFetchDiagnostics
): RemoteJob[] {
  const { rows } = oracleRequisitionRows(payload);
  if (rows.length > 200) throw new Error('Oracle Recruiting returned more than the requested 200 requisitions.');
  if (diagnostics) diagnostics.recordsSeen += rows.length;
  const jobs = new Map<string, RemoteJob>();
  for (const row of rows) {
    const id = asText(row.Id) ?? asText(row.RequisitionId) ?? asText(row.RequisitionNumber);
    const title = asText(row.Title) ?? asText(row.JobTitle) ?? asText(row.ExternalTitle);
    if (!id || !title) {
      if (diagnostics) diagnostics.recordsRejected++;
      continue;
    }
    const primaryValue = row.PrimaryLocation ?? row.Location ?? row.PrimaryLocationName;
    const primaryRecord = asRecord(primaryValue);
    const primary = asText(primaryRecord?.LocationName) ?? asText(primaryRecord?.Name)
      ?? asText(primaryRecord?.Location) ?? asText(primaryValue);
    const secondary = Array.isArray(row.secondaryLocations)
      ? row.secondaryLocations.map((value) => {
        const location = asRecord(value);
        return asText(location?.LocationName) ?? asText(location?.Name) ?? asText(location?.Location);
      }).filter((value): value is string => Boolean(value))
      : [];
    const locations = [...new Set([primary, ...secondary].filter((value): value is string => Boolean(value)))];
    const employment = asText(row.EmploymentType) ?? asText(row.RegularOrTemporary)
      ?? asText(row.WorkerType) ?? asText(row.WorkType);
    const workplace = asText(row.WorkplaceType) ?? asText(row.WorkplaceTypeCode);
    const url = new URL(
      '/hcmUI/CandidateExperience/' + encodeURIComponent(language) + '/sites/' + encodeURIComponent(siteNumber) + '/job/' + encodeURIComponent(id),
      boardOrigin
    ).toString();
    const applyUrl = asUrl(row.ExternalApplyURL) ?? asUrl(row.ApplyUrl) ?? url;
    const description = asText(row.ExternalDescriptionStr) ?? asText(row.ExternalDescription)
      ?? asText(row.JobDescription) ?? asText(row.ShortDescriptionStr);
    const job: RemoteJob = {
      sourceJobId: id,
      title: title.slice(0, 500),
      employerName: asText(row.LegalEmployer) ?? asText(row.CompanyName) ?? config.displayName,
      locationText: locations.join(' · ') || null,
      employmentType: employmentKind(employment),
      employmentRelationship: /contract/i.test(employment ?? '') ? 'contract'
        : /temporary|seasonal/i.test(employment ?? '') ? 'temporary'
          : /regular|permanent/i.test(employment ?? '') ? 'permanent' : null,
      workArrangement: arrangementKind(workplace) ?? (row.IsRemote === true || locations.some((value) => /remote/i.test(value)) ? 'remote' : null),
      descriptionText: normalizeJobDescription(description),
      postedAt: postedDate(row.PostedDate ?? row.ExternalPostedStartDate ?? row.CreationDate),
      sourceUrl: url,
      applyUrl
    };
    const previous = jobs.get(id);
    if (previous) {
      if (diagnostics) diagnostics.recordsDeduplicated++;
      previous.locationText = [...new Set([...(previous.locationText ?? '').split(' · '), ...(job.locationText ?? '').split(' · ')].filter(Boolean))].join(' · ') || null;
      previous.descriptionText = job.descriptionText ?? previous.descriptionText;
      previous.applyUrl = job.applyUrl ?? previous.applyUrl;
    } else {
      jobs.set(id, job);
    }
  }
  return [...jobs.values()];
}

export async function fetchOracleRecruiting(config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (board.protocol !== 'https:' || !board.hostname.toLowerCase().endsWith('.oraclecloud.com')) {
    throw new Error('Oracle Recruiting source must use an HTTPS Oracle Cloud Candidate Experience host.');
  }
  const match = /\/hcmUI\/CandidateExperience\/([^/]+)\/sites\/([a-z0-9_-]{1,80})\/(?:jobs|requisitions)\/?$/i.exec(board.pathname);
  const language = match?.[1];
  const siteNumber = match?.[2];
  if (!language || !siteNumber) throw new Error('Oracle Recruiting source must include a Candidate Experience language and site number.');
  const finder = ['siteNumber=' + siteNumber];
  const keyword = (options.searchQuery.trim() || options.targetTitles.find(Boolean) || '').slice(0, 100).replace(/["\\,;]/g, ' ').replace(/\\s+/g, ' ').trim();
  const location = options.locationLabel.trim().slice(0, 100).replace(/["\\,;]/g, ' ').replace(/\\s+/g, ' ').trim();
  if (keyword) finder.push('keyword="' + keyword + '"');
  if (location) finder.push('location="' + location + '"');
  finder.push('limit=100', 'sortBy=POSTING_DATES_DESC');
  const buildEndpoint = (offset: number): string => {
    const endpoint = new URL('/hcmRestApi/resources/latest/recruitingCEJobRequisitions', board.origin);
    endpoint.searchParams.set('onlyData', 'true');
    endpoint.searchParams.set('expand', 'requisitionList.secondaryLocations');
    endpoint.searchParams.set('finder', 'findReqs;' + [...finder, 'offset=' + offset].join(','));
    return endpoint.toString();
  };
  const payloads = await fetchApprovedSourceJsonPages(config, buildEndpoint(0), (pageIndex, payload) => {
    const { rows, page } = oracleRequisitionRows(payload);
    const block = (Array.isArray(page.items) ? page.items.map(asRecord).find((item) => item && Array.isArray(item.requisitionList)) : null) as RecordValue | null;
    const actualLimit = Number(page.limit ?? block?.Limit ?? 100);
    const total = Number(block?.TotalJobsCount ?? page.totalResults ?? 0);
    const hasMore = page.hasMore === true || (Number.isFinite(total) && total > 0 && (pageIndex + 1) * actualLimit < total);
    return rows.length > 0 && hasMore
      ? buildEndpoint((pageIndex + 1) * actualLimit)
      : null;
  });
  const jobs = new Map<string, RemoteJob>();
  for (const payload of payloads) {
    for (const job of parseOracleRecruitingJobs(config, payload, siteNumber, language, board.origin, diagnostics)) {
      const existing = jobs.get(job.sourceJobId);
      if (existing) {
        if (diagnostics) diagnostics.recordsDeduplicated++;
        existing.locationText = [...new Set([...(existing.locationText ?? '').split(' · '), ...(job.locationText ?? '').split(' · ')].filter(Boolean))].join(' · ') || null;
        existing.descriptionText = job.descriptionText ?? existing.descriptionText;
        existing.applyUrl = job.applyUrl ?? existing.applyUrl;
      } else {
        jobs.set(job.sourceJobId, job);
      }
    }
  }
  return [...jobs.values()];
}

function parseCareerSiteCards(
  config: SourceConfig,
  html: string,
  baseUrl: string,
  kind: 'successfactors' | 'icims',
  diagnostics?: SourceFetchDiagnostics
): RemoteJob[] {
  const candidates: Array<{ id: string; title: string; url: string; context: string }> = [];
  let rejected = 0;
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (const anchor of html.matchAll(anchorPattern)) {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(anchor[1] ?? '')?.[1];
    if (!href) continue;
    const safeUrl = sameBoardUrl(decodeCareerHtml(href), baseUrl);
    if (!safeUrl) continue;
    let url: URL;
    try { url = new URL(safeUrl); } catch { continue; }
    let id: string | null = null;
    if (kind === 'icims') {
      id = /\/jobs\/(\d+)(?:\/|$)/i.exec(url.pathname)?.[1] ?? null;
    } else {
      id = url.searchParams.get('career_job_req_id') ?? url.searchParams.get('career_job_id')
        ?? /\/(?:job|jobs)\/(?:[^/]+\/)*(\d{4,})(?:[_/-][^/]*)?$/i.exec(url.pathname)?.[1] ?? null;
    }
    if (!id || id.length > 120) continue;
    const title = careerHtmlText(anchor[2] ?? '').replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3 || /^(?:apply|view|details|learn more|read more)$/i.test(title)) { rejected++; continue; }
    candidates.push({ id, title, url: safeUrl, context: careerCardContext(html, anchor.index ?? 0) });
  }
  if (diagnostics) diagnostics.recordsSeen += candidates.length + rejected;
  const jobs = new Map<string, RemoteJob>();
  for (const candidate of candidates) {
    const location = careerCardField(candidate.context, /location|worksite|city|remote/i);
    const employment = careerCardField(candidate.context, /employment|job type|schedule|hours/i);
    const posted = careerCardField(candidate.context, /posted|date published|date created/i);
    const job: RemoteJob = {
      sourceJobId: candidate.id,
      title: candidate.title.slice(0, 500),
      employerName: config.displayName,
      locationText: location,
      employmentType: employmentKind(employment),
      employmentRelationship: /contract/i.test(employment ?? '') ? 'contract'
        : /temporary|seasonal/i.test(employment ?? '') ? 'temporary' : null,
      workArrangement: arrangementKind([location, employment].filter(Boolean).join(' ')),
      descriptionText: null,
      postedAt: postedDate(posted),
      sourceUrl: candidate.url,
      applyUrl: candidate.url
    };
    const previous = jobs.get(candidate.id);
    if (previous) {
      if (diagnostics) diagnostics.recordsDeduplicated++;
      if (!previous.locationText && job.locationText) previous.locationText = job.locationText;
      continue;
    }
    jobs.set(candidate.id, job);
  }
  if (diagnostics) diagnostics.recordsRejected += rejected;
  return [...jobs.values()];
}

export function parseSuccessFactorsSearchResults(
  config: SourceConfig,
  html: string,
  baseUrl: string,
  diagnostics?: SourceFetchDiagnostics
): RemoteJob[] {
  return parseCareerSiteCards(config, html, baseUrl, 'successfactors', diagnostics);
}

export function parseICIMSSearchResults(
  config: SourceConfig,
  html: string,
  baseUrl: string,
  diagnostics?: SourceFetchDiagnostics
): RemoteJob[] {
  return parseCareerSiteCards(config, html, baseUrl, 'icims', diagnostics);
}

export async function fetchSuccessFactors(config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (board.protocol !== 'https:' || board.username || board.password) {
    throw new Error('SuccessFactors source must be a public HTTPS career-site URL.');
  }
  const search = new URL(board.toString());
  if (/\/search-jobs\/?$/i.test(search.pathname)) {
    if (options.searchQuery.trim()) search.searchParams.set('q', options.searchQuery.trim().slice(0, 100));
    else search.searchParams.delete('q');
    if (options.locationLabel.trim()) search.searchParams.set('locationsearch', options.locationLabel.trim().slice(0, 100));
    else search.searchParams.delete('locationsearch');
    search.searchParams.set('startrow', '0');
  } else {
    search.searchParams.delete('career_job_req_id');
    search.searchParams.delete('career_job_id');
    search.searchParams.set('career_ns', 'job_listing');
    search.searchParams.set('navBarLevel', 'JOB_SEARCH');
  }
  const buildEndpoint = (startrow: number): string => {
    const page = new URL(search.toString());
    if (/\/search-jobs\/?$/i.test(page.pathname)) page.searchParams.set('startrow', String(startrow));
    return page.toString();
  };
  const pages = await fetchApprovedSourceHtmlPages(config, buildEndpoint(0), board.hostname, (pageIndex, html) => {
    const explicitNext = nextCareerPage(html, buildEndpoint(pageIndex * 25));
    if (explicitNext) return explicitNext;
    if (!/\/search-jobs\/?$/i.test(search.pathname)) return null;
    const jobsOnPage = parseSuccessFactorsSearchResults(config, html, buildEndpoint(pageIndex * 25));
    return jobsOnPage.length >= 25 ? buildEndpoint((pageIndex + 1) * 25) : null;
  });
  const jobs = new Map<string, RemoteJob>();
  for (const [index, html] of pages.entries()) {
    for (const job of parseSuccessFactorsSearchResults(config, html, buildEndpoint(index * 25), diagnostics)) {
      if (!jobs.has(job.sourceJobId)) jobs.set(job.sourceJobId, job);
      else if (diagnostics) diagnostics.recordsDeduplicated++;
    }
  }
  return [...jobs.values()];
}

export async function fetchICIMS(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (board.protocol !== 'https:' || !board.hostname.toLowerCase().endsWith('.icims.com')) {
    throw new Error('iCIMS source must use an HTTPS employer icims.com career host.');
  }
  const search = new URL('/jobs/search', board.origin);
  search.searchParams.set('ss', '1');
  search.searchParams.set('in_iframe', '1');
  search.searchParams.set('pr', '0');
  const pages = await fetchApprovedSourceHtmlPages(config, search.toString(), board.hostname, (_pageIndex, html) =>
    nextCareerPage(html, search.toString())
  );
  const jobs = new Map<string, RemoteJob>();
  for (const [index, html] of pages.entries()) {
    const pageUrl = new URL(search.toString());
    pageUrl.searchParams.set('pr', String(index));
    for (const job of parseICIMSSearchResults(config, html, pageUrl.toString(), diagnostics)) {
      if (!jobs.has(job.sourceJobId)) jobs.set(job.sourceJobId, job);
      else if (diagnostics) diagnostics.recordsDeduplicated++;
    }
  }
  return [...jobs.values()];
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
      description: descriptionParts.join('\n\n'),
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
export function fetchNEOGOV(config: SourceConfig, _options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  return fetchNeogovJobs(config, diagnostics);
}
