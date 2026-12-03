// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { z } from 'zod';
import type { RemoteJob, SourceConfig, SourceFetchDiagnostics, SourceSearchOptions } from './sources.js';
import { normalizeJobDescription } from '#lib/job-content.js';
import { fetchJsonWithCache, fetchTextWithCache } from './source-http-cache.js';
import { fetchPinnedPublicWithRedirects } from './secure-public-fetch.js';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
function safeUrl(value: unknown): string | null {
  const input = stringValue(value);
  if (!input) return null;
  try {
    const url = new URL(input);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}
function safeOriginalHttpsUrl(value: unknown): string | null {
  const input = typeof value === 'string' ? value : '';
  if (!input || input.length > 2048 || input !== input.trim()) return null;
  try {
    const url = new URL(input);
    return url.protocol === 'https:' && !url.username && !url.password ? input : null;
  } catch { return null; }
}
function textValue(value: unknown): string | null {
  return normalizeJobDescription(stringValue(value));
}
function employmentType(value: string | null): string | null {
  if (!value) return null;
  const text = value.toLowerCase();
  if (text.includes('full')) return 'fulltime';
  if (text.includes('part')) return 'parttime';
  if (text.includes('intern')) return 'internship';
  if (text.includes('contract')) return 'contract';
  if (text.includes('temporary') || text.includes('seasonal')) return 'temporary';
  return null;
}
function relationship(value: string | null): string | null {
  if (!value) return null;
  const text = value.toLowerCase();
  if (text.includes('contract')) return 'contract';
  if (text.includes('temporary') || text.includes('seasonal')) return 'temporary';
  if (text.includes('permanent') || text.includes('regular')) return 'permanent';
  return null;
}
function buildSourceSearches(options: SourceSearchOptions): Array<{ location: string; query: string }> {
  const queries = titleQueryVariants(options);
  const locations = [...new Set([...(options.nearbyPostalCodes ?? []), options.locationLabel.trim()].filter(Boolean))].slice(0, 3);
  return locations.length
    ? locations.flatMap((location) => queries.map((query) => ({ location, query })))
    : queries.map((query) => ({ location: '', query }));
}

async function fetchJson(url: URL, headers: Record<string, string> = {}, init: Pick<RequestInit, 'method' | 'body'> & { maxAgeMs?: number; maxResponseBytes?: number } = {}): Promise<unknown> {
  return fetchJsonWithCache(url, {
    headers,
    method: init.method ?? 'GET',
    body: typeof init.body === 'string' ? init.body : null,
    errorLabel: 'provider',
    ...(init.maxAgeMs === undefined ? {} : { maxAgeMs: init.maxAgeMs }),
    ...(init.maxResponseBytes === undefined ? {} : { maxResponseBytes: init.maxResponseBytes })
  });
}

function phrase(options: SourceSearchOptions): string {
  const targetTitle = options.targetTitles.map((title) => title.trim()).find(Boolean);
  return (options.searchQuery.trim() || targetTitle || '').slice(0, 100);
}

function titleQueryVariants(options: SourceSearchOptions): string[] {
  const searchQuery = options.searchQuery.trim();
  const titles = [...new Set(options.targetTitles.map((title) => title.trim()).filter(Boolean))];
  if (titles.length === 0) return [searchQuery.slice(0, 100)].filter(Boolean);
  const variants: string[] = [];
  const seen = new Set<string>();
  for (const value of [searchQuery, ...titles]) {
    const normalized = value.trim().toLocaleLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    variants.push(value);
    if (variants.length >= 3) break;
  }
  const synonymRules: Array<[RegExp, string[]]> = [
    [/\b(retail|store|sales associate|team member|sales floor)\b/i, ['cashier', 'stock associate', 'store associate']],
    [/\bcashier\b/i, ['front end associate', 'retail associate', 'guest services']],
    [/\b(stocker|stock associate|inventory associate)\b/i, ['merchandise associate', 'fulfillment associate', 'warehouse associate']],
    [/\b(customer service|customer support)\b/i, ['guest services', 'service desk associate', 'call center representative']],
    [/\b(warehouse|fulfillment)\b/i, ['picker packer', 'material handler', 'stocker']],
    [/\b(administrative assistant|office assistant)\b/i, ['receptionist', 'administrative coordinator', 'office coordinator']],
    [/\b(security guard|security officer)\b/i, ['loss prevention associate', 'asset protection']],
    [/\b(driver|delivery)\b/i, ['route driver', 'delivery associate', 'courier']]
  ];
  for (const title of titles.slice(0, 2)) {
    const rule = synonymRules.find(([pattern]) => pattern.test(title));
    for (const synonym of rule?.[1] ?? []) {
      if (variants.length >= 3) break;
      if (!variants.some((item) => item.toLowerCase() === synonym.toLowerCase())) variants.push(synonym);
    }
    if (variants.length >= 3) break;
  }
  return variants.map((item) => item.slice(0, 100));
}

export async function fetchJobicy(_config: SourceConfig, options: SourceSearchOptions): Promise<RemoteJob[]> {
  const url = new URL('https://jobicy.com/api/jobs');
  url.searchParams.set('count', '100');
  url.searchParams.set('geo', 'usa');
  const query = phrase(options);
  if (/^[a-z0-9_-]{2,30}$/i.test(query)) url.searchParams.set('tag', query);
  const payload = z.object({ jobs: z.array(z.unknown()).max(100) }).passthrough().safeParse(await fetchJson(url));
  if (!payload.success) throw new Error('Jobicy response did not match the expected format.');
  return payload.data.jobs.flatMap((item) => {
    const job = record(item);
    const id = job?.id;
    const title = stringValue(job?.jobTitle);
    const company = stringValue(job?.companyName);
    if ((typeof id !== 'string' && typeof id !== 'number') || !title || !company) return [];
    const location = stringValue(job?.jobGeo);
    const types = Array.isArray(job?.jobType) ? job.jobType.filter((v): v is string => typeof v === 'string').join(' ') : stringValue(job?.jobType);
    const salaryPeriod = stringValue(job?.salaryPeriod)?.toLowerCase() ?? '';
    const min = typeof job?.salaryMin === 'number' ? job.salaryMin : Number(job?.salaryMin);
    const max = typeof job?.salaryMax === 'number' ? job.salaryMax : Number(job?.salaryMax);
    const hourlyPayRange = salaryPeriod.includes('hour') && Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max >= min
      ? { minCents: Math.round(min * 100), maxCents: Math.round(max * 100) }
      : null;
    const link = safeUrl(job?.url);
    return [{
      sourceJobId: String(id), title, employerName: company, locationText: location,
      employmentType: employmentType(types), employmentRelationship: relationship(types),
      workArrangement: /remote/i.test(location ?? '') ? 'remote' : null,
      descriptionText: textValue(job?.jobDescription) ?? textValue(job?.jobExcerpt),
      postedAt: stringValue(job?.pubDate), sourceUrl: link, applyUrl: link, hourlyPayRange
    }];
  });
}

export async function fetchRemotive(
  _config: SourceConfig,
  _options: SourceSearchOptions,
  diagnostics?: SourceFetchDiagnostics
): Promise<RemoteJob[]> {
  const url = new URL('https://remotive.com/api/remote-jobs');
  url.searchParams.set('limit', '40');
  // Remotive recommends at most four requests per day. One stable URL and a six-hour cache enforce that cadence.
  const response = await fetchJson(url, {}, { maxAgeMs: 6 * 60 * 60 * 1000, maxResponseBytes: 1024 * 1024 });
  const payload = z.object({ jobs: z.array(z.unknown()).max(40) }).passthrough().safeParse(response);
  if (!payload.success) throw new Error('Remotive response did not match the expected remote-jobs format.');
  if (diagnostics) diagnostics.recordsSeen += payload.data.jobs.length;
  return payload.data.jobs.flatMap((item) => {
    const job = record(item);
    const id = job?.id;
    const title = stringValue(job?.title);
    const company = stringValue(job?.company_name);
    const sourceUrl = safeUrl(job?.url);
    if ((typeof id !== 'string' && typeof id !== 'number') || !/^[A-Za-z0-9_-]{1,128}$/.test(String(id)) || !title || !company ||
        !sourceUrl || new URL(sourceUrl).hostname.toLowerCase() !== 'remotive.com') {
      if (diagnostics) diagnostics.recordsRejected++;
      return [];
    }
    const jobType = stringValue(job?.job_type);
    const postedAt = stringValue(job?.publication_date);
    const location = stringValue(job?.candidate_required_location) ?? 'Remote';
    return [{
      sourceJobId: String(id),
      title,
      employerName: company,
      locationText: location,
      employmentType: employmentType(jobType),
      employmentRelationship: relationship(jobType),
      workArrangement: 'remote',
      descriptionText: textValue(job?.description),
      postedAt: postedAt && Number.isFinite(Date.parse(/(?:Z|[+-]\\d{2}:?\\d{2})$/i.test(postedAt) ? postedAt : postedAt + 'Z'))
        ? new Date(/(?:Z|[+-]\\d{2}:?\\d{2})$/i.test(postedAt) ? postedAt : postedAt + 'Z').toISOString()
        : null,
      sourceUrl,
      applyUrl: sourceUrl
    }];
  });
}

export async function fetchRemoteOk(_config: SourceConfig): Promise<RemoteJob[]> {
  const url = new URL('https://remoteok.com/api');
  const payload = z.array(z.unknown()).max(5000).safeParse(await fetchJson(url));
  if (!payload.success) throw new Error('Remote OK response did not match the expected format.');
  return payload.data.flatMap((item) => {
    const job = record(item);
    const id = job?.id;
    const title = stringValue(job?.position);
    const company = stringValue(job?.company);
    if ((typeof id !== 'string' && typeof id !== 'number') || !title || !company) return [];
    const tags = Array.isArray(job?.tags) ? job.tags.filter((v): v is string => typeof v === 'string').join(' ') : '';
    const location = stringValue(job?.location) ?? 'Remote';
    const sourceUrl = safeUrl(job?.url);
    return [{
      sourceJobId: String(id), title, employerName: company, locationText: location,
      employmentType: employmentType(tags), employmentRelationship: relationship(tags),
      workArrangement: 'remote', descriptionText: textValue(job?.description),
      postedAt: stringValue(job?.date), sourceUrl,
      applyUrl: safeUrl(job?.apply_url) ?? sourceUrl
    }];
  });
}

export async function fetchAdzuna(config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const appId = process.env.ADZUNA_APP_ID?.trim();
  const appKey = process.env.ADZUNA_APP_KEY?.trim();
  if (!appId || !appKey) throw new Error('Set ADZUNA_APP_ID and ADZUNA_APP_KEY to enable this source.');
  const country = /^[a-z]{2}$/i.test(config.identifier) ? config.identifier.toLowerCase() : 'us';
  const searches = buildSourceSearches(options);
  const jobs = new Map<string, RemoteJob>();
  const seenIds = new Set<string>();
  let requestBudget = 10;
  for (const search of searches) {
    for (let page = 1; page <= 3 && requestBudget > 0; page++) {
      const url = new URL('https://api.adzuna.com/v1/api/jobs/' + country + '/search/' + page);
      url.searchParams.set('app_id', appId);
      url.searchParams.set('app_key', appKey);
      url.searchParams.set('results_per_page', '100');
      url.searchParams.set('content-type', 'application/json');
      if (search.query) url.searchParams.set('what', search.query);
      if (search.location) url.searchParams.set('where', search.location.slice(0, 100));
      if (search.location && options.radiusMiles) url.searchParams.set('distance', String(Math.max(1, Math.min(150, Math.round(options.radiusMiles)))));
      const payload = z.object({ results: z.array(z.unknown()).max(100) }).passthrough().safeParse(await fetchJson(url));
      requestBudget--;
      if (!payload.success) throw new Error('Adzuna response did not match the expected format.');
      if (diagnostics) diagnostics.recordsSeen += payload.data.results.length;
      let freshCount = 0;
      for (const item of payload.data.results) {
        const job = record(item);
        const company = stringValue(record(job?.company)?.display_name);
        const title = stringValue(job?.title);
        const id = job?.id;
        if ((typeof id !== 'string' && typeof id !== 'number') || !title || !company) {
          if (diagnostics) diagnostics.recordsRejected++;
          continue;
        }
        const sourceJobId = String(id);
        if (seenIds.has(sourceJobId)) {
          if (diagnostics) diagnostics.recordsDeduplicated++;
          continue;
        }
        seenIds.add(sourceJobId);
        freshCount++;
        const location = stringValue(record(job?.location)?.display_name);
        const link = safeUrl(job?.redirect_url);
        jobs.set(sourceJobId, {
          sourceJobId, title, employerName: company, locationText: location,
          employmentType: employmentType(stringValue(job?.contract_time)),
          employmentRelationship: relationship(stringValue(job?.contract_type)),
          workArrangement: /remote/i.test(location ?? '') ? 'remote' : null,
          descriptionText: textValue(job?.description), postedAt: stringValue(job?.created),
          sourceUrl: link, applyUrl: link
        });
      }
      if (payload.data.results.length < 100 || freshCount === 0) break;
    }
    if (requestBudget <= 0) break;
  }
  return [...jobs.values()];
}


export async function fetchUsaJobs(_config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const apiKey = process.env.USAJOBS_API_KEY?.trim();
  const email = process.env.USAJOBS_USER_AGENT_EMAIL?.trim();
  if (!apiKey || !email) throw new Error('Set USAJOBS_API_KEY and USAJOBS_USER_AGENT_EMAIL to enable this source.');
  const queries = titleQueryVariants(options);
  const locations = [...new Set([...(options.nearbyPostalCodes ?? []), options.locationLabel.trim()].filter(Boolean))].slice(0, 3);
  const searches = locations.length
    ? locations.flatMap((location) => queries.map((query) => ({ location, query })))
    : queries.map((query) => ({ location: '', query }));
  const jobs = new Map<string, RemoteJob>();
  const seenIds = new Set<string>();
  let requestBudget = 10;
  for (const search of searches) {
    for (let page = 1; page <= 3 && requestBudget > 0; page++) {
      const url = new URL('https://data.usajobs.gov/api/Search');
      url.searchParams.set('ResultsPerPage', '100');
      url.searchParams.set('Page', String(page));
      url.searchParams.set('Fields', 'Full');
      url.searchParams.set('WhoMayApply', 'Public');
      if (search.query) url.searchParams.set('Keyword', search.query);
      if (search.location) url.searchParams.set('LocationName', search.location.slice(0, 100));
      url.searchParams.set('Radius', String(Math.max(1, Math.min(150, Math.round(options.radiusMiles ?? 25)))));
      const payload = await fetchJson(url, {
        'User-Agent': email,
        'Authorization-Key': apiKey
      });
      requestBudget--;
      const searchResult = record(record(payload)?.SearchResult);
      const items = searchResult?.SearchResultItems;
      if (!Array.isArray(items) || items.length > 100) throw new Error('USAJOBS response did not match the expected format.');
      if (diagnostics) diagnostics.recordsSeen += items.length;
      let freshCount = 0;
      for (const item of items) {
        const descriptor = record(record(item)?.MatchedObjectDescriptor);
        const id = stringValue(descriptor?.PositionID) ?? stringValue(record(item)?.MatchedObjectId);
        const title = stringValue(descriptor?.PositionTitle);
        const company = stringValue(descriptor?.OrganizationName) ?? stringValue(descriptor?.DepartmentName);
        if (!id || !title || !company) {
          if (diagnostics) diagnostics.recordsRejected++;
          continue;
        }
        if (seenIds.has(id)) {
          if (diagnostics) diagnostics.recordsDeduplicated++;
          continue;
        }
        seenIds.add(id);
        freshCount++;
        const schedule = Array.isArray(descriptor?.PositionSchedule)
          ? descriptor.PositionSchedule.map((value) => stringValue(record(value)?.Name)).filter(Boolean).join(' ')
          : '';
        const offering = Array.isArray(descriptor?.PositionOfferingType)
          ? descriptor.PositionOfferingType.map((value) => stringValue(record(value)?.Name)).filter(Boolean).join(' ')
          : '';
        const details = record(record(descriptor?.UserArea)?.Details);
        const location = stringValue(descriptor?.PositionLocationDisplay);
        const link = safeUrl(descriptor?.PositionURI);
        const description = [
          stringValue(details?.JobSummary),
          stringValue(details?.MajorDuties),
          stringValue(descriptor?.QualificationSummary)
        ].filter(Boolean).join(' ');
        jobs.set(id, {
          sourceJobId: id, title, employerName: company, locationText: location,
          employmentType: employmentType(schedule), employmentRelationship: relationship(offering),
          workArrangement: /remote/i.test(location ?? '') ? 'remote' : null,
          descriptionText: textValue(description), postedAt: stringValue(descriptor?.PublicationStartDate),
          sourceUrl: link, applyUrl: link, isGovernment: true
        });
      }
      const numberOfPages = Number(searchResult?.NumberOfPages);
      if (items.length < 100 || freshCount === 0 ||
        Number.isFinite(numberOfPages) && numberOfPages > 0 && page >= numberOfPages) break;
    }
    if (requestBudget <= 0) break;
  }
  return [...jobs.values()];
}



function isGovernmentEmployer(value: string): boolean {
  return /\b(?:united states|u\.?s\.? (?:department|government|army|navy|air force|marine corps)|federal government|department of|state of|city of|county of|town of|village of|tribal government|school district|public schools|public library|municipal(?:ity| government)?|transit authority|port authority)\b|\b(?:[\w'’.-]+\s+){1,3}(?:county|city|township|borough)\b/i.test(value);
}


export async function fetchHimalayas(config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const country = config.identifier.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new Error('Himalayas requires a two-letter country code.');
  const apiKey = process.env.HIMALAYAS_API_KEY?.trim();
  if (apiKey && apiKey.length > 300) throw new Error('HIMALAYAS_API_KEY is invalid.');

  const query = phrase(options);
  const jobs = new Map<string, RemoteJob>();
  const pageLimit = apiKey ? 6 : 3;
  for (let page = 1; page <= pageLimit; page++) {
    const url = new URL('https://himalayas.app/jobs/api/search');
    url.searchParams.set('country', country);
    url.searchParams.set('sort', 'recent');
    url.searchParams.set('page', String(page));
    if (query) url.searchParams.set('q', query);

    const response = await fetchJson(
      url,
      apiKey ? { authorization: 'Bearer ' + apiKey } : {},
      { maxAgeMs: 60 * 60 * 1000, maxResponseBytes: 1024 * 1024 }
    );
    const payload = z.object({ jobs: z.array(z.unknown()).max(20) }).passthrough().safeParse(response);
    if (!payload.success) throw new Error('Himalayas response did not match the expected remote-jobs format.');
    if (payload.data.jobs.length === 0) break;

    for (const item of payload.data.jobs) {
      if (diagnostics) diagnostics.recordsSeen++;
      const job = record(item);
      const guid = stringValue(job?.guid);
      const title = stringValue(job?.title);
      const company = stringValue(job?.companyName);
      const expirySeconds = typeof job?.expiryDate === 'number' ? job.expiryDate : Number(job?.expiryDate);
      const validThrough = Number.isFinite(expirySeconds) && expirySeconds > 0 && expirySeconds < 253402300800
        ? new Date(expirySeconds * 1000).toISOString()
        : null;
      if (!guid || guid.length > 1024 || !title || title.length > 500 || !company || company.length > 200 || !validThrough || Date.parse(validThrough) <= Date.now()) {
        if (diagnostics) diagnostics.recordsRejected++;
        continue;
      }
      if (jobs.has(guid)) {
        if (diagnostics) diagnostics.recordsDeduplicated++;
        continue;
      }
      const restrictions = Array.isArray(job?.locationRestrictions)
        ? job.locationRestrictions.filter((value): value is string => typeof value === 'string').map((value) => value.toUpperCase())
        : [];
      if (restrictions.length > 0 && !restrictions.includes(country)) {
        if (diagnostics) diagnostics.recordsRejected++;
        continue;
      }
      const min = typeof job?.minSalary === 'number' ? job.minSalary : Number(job?.minSalary);
      const max = typeof job?.maxSalary === 'number' ? job.maxSalary : Number(job?.maxSalary);
      const currency = stringValue(job?.currency)?.toUpperCase();
      const hasSalary = (typeof job?.minSalary === 'number' || typeof job?.minSalary === 'string' && job.minSalary.trim() !== '')
        && (typeof job?.maxSalary === 'number' || typeof job?.maxSalary === 'string' && job.maxSalary.trim() !== '');
      const hourlyPayRange = String(job?.salaryPeriod ?? 'annual').toLowerCase() === 'hourly'
        && currency === 'USD' && hasSalary && Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max >= min
        ? { minCents: Math.round(min * 100), maxCents: Math.round(max * 100) }
        : null;
      const applicationLink = safeOriginalHttpsUrl(job?.applicationLink);
      if (!applicationLink) {
        if (diagnostics) diagnostics.recordsRejected++;
        continue;
      }
      const guidUrl = safeOriginalHttpsUrl(guid);
      const sourceUrl = guidUrl && new URL(guidUrl).hostname.toLowerCase() === 'himalayas.app'
        ? guidUrl
        : 'https://himalayas.app';
      const publishedSeconds = typeof job?.pubDate === 'number' ? job.pubDate : Number(job?.pubDate);
      const postedAt = Number.isFinite(publishedSeconds) && publishedSeconds > 0 && publishedSeconds < 253402300800
        ? new Date(publishedSeconds * 1000).toISOString()
        : null;

      jobs.set(guid, {
        sourceJobId: guid,
        title,
        employerName: company,
        locationText: 'Remote · ' + country + ' eligible',
        employmentType: employmentType(stringValue(job?.employmentType)),
        employmentRelationship: relationship(stringValue(job?.employmentType)),
        workArrangement: 'remote',
        descriptionText: textValue(job?.description) ?? textValue(job?.excerpt),
        postedAt,
        sourceUrl,
        applyUrl: applicationLink,
        hourlyPayRange,
        validThrough
      });
    }
  }
  return [...jobs.values()];
}

export async function fetchJooble(_config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const apiKey = process.env.JOOBLE_API_KEY?.trim();
  if (!apiKey || apiKey.length > 300) throw new Error('Set JOOBLE_API_KEY to enable Jooble.');
  const queryVariants = titleQueryVariants(options);
  const queries = (queryVariants.length ? queryVariants : ['jobs']).slice(0, 3);
  const location = options.locationLabel.trim().slice(0, 100) || 'United States';
  const requestedRadius = Math.max(0, Math.min(80, Math.round((options.radiusMiles ?? 25) * 1.609)));
  const joobleRadius = [0, 4, 8, 16, 26, 40, 80].reduce((nearest, value) =>
    Math.abs(value - requestedRadius) < Math.abs(nearest - requestedRadius) ? value : nearest, 0);
  const jobs = new Map<string, RemoteJob>();
  let requestBudget = 6;

  for (const keywords of queries) {
    for (let page = 1; page <= 3 && requestBudget > 0; page++) {
      const url = new URL('https://jooble.org/api/' + encodeURIComponent(apiKey));
      const response = await fetchJson(url, {
        'content-type': 'application/json',
        accept: 'application/json'
      }, {
        method: 'POST',
        body: JSON.stringify({
          keywords,
          location,
          radius: String(joobleRadius),
          page: String(page),
          ResultOnPage: 50,
          SearchMode: 0,
          companysearch: false
        })
      });
      requestBudget--;
      const payload = record(response);
      if (!payload || !Array.isArray(payload.jobs) || payload.jobs.length > 50) {
        throw new Error('Jooble response did not match the expected job-search format.');
      }
      const items = payload.jobs;
      if (diagnostics) diagnostics.recordsSeen += items.length;
      let freshCount = 0;
      for (const value of items) {
        const item = record(value);
        const idValue = item?.id;
        const id = typeof idValue === 'string' || typeof idValue === 'number' ? String(idValue) : '';
        const title = stringValue(item?.title);
        const employer = stringValue(item?.company);
        const link = safeUrl(item?.link);
        if (!item || !id || !title || !employer || !link) {
          if (diagnostics) diagnostics.recordsRejected++;
          continue;
        }
        if (jobs.has(id)) {
          if (diagnostics) diagnostics.recordsDeduplicated++;
          continue;
        }
        freshCount++;
        const updated = stringValue(item.updated);
        const updatedAt = updated ? Date.parse(updated) : NaN;
        jobs.set(id, {
          sourceJobId: id,
          title,
          employerName: employer,
          locationText: stringValue(item.location),
          employmentType: employmentType(stringValue(item.type)),
          employmentRelationship: relationship(stringValue(item.type)) ?? (employmentType(stringValue(item.type)) ? 'permanent' : null),
          workArrangement: /remote/i.test(stringValue(item.type) ?? '') ? 'remote' : null,
          descriptionText: textValue(item.snippet),
          postedAt: Number.isFinite(updatedAt) ? new Date(updatedAt).toISOString() : null,
          sourceUrl: link,
          applyUrl: link,
          isGovernment: isGovernmentEmployer(employer)
        });
      }
      const total = Number(payload.totalCount);
      if (items.length < 50 || freshCount === 0 || Number.isFinite(total) && total > 0 && page * 50 >= total) break;
    }
    if (requestBudget <= 0) break;
  }
  return [...jobs.values()];
}

export async function fetchCareerOneStop(_config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const token = process.env.CAREERONESTOP_API_TOKEN?.trim();
  const userId = process.env.CAREERONESTOP_USER_ID?.trim();
  if (!token || !userId) throw new Error('Set CAREERONESTOP_API_TOKEN and CAREERONESTOP_USER_ID to enable this source.');
  const queries = titleQueryVariants(options);
  const locations = [...new Set([...(options.nearbyPostalCodes ?? []), options.locationLabel.trim()].filter(Boolean))].slice(0, 3);
  const searches = (queries.length ? queries : ['jobs']).flatMap((query) =>
    (locations.length ? locations : ['United States']).map((location) => ({ query, location }))
  );
  const jobs = new Map<string, RemoteJob>();
  const seenIds = new Set<string>();
  const pageSize = 25;
  let requestBudget = 6;

  for (const search of searches) {
    for (let page = 0; page < 3 && requestBudget > 0; page++) {
      const segments = [userId, search.query, search.location,
        String(Math.max(1, Math.min(150, Math.round(options.radiusMiles ?? 25)))),
        'acquisitiondate', 'DESC', String(page * pageSize), String(pageSize), '60'];
      const url = new URL('https://api.careeronestop.org/v2/jobsearch/' + segments.map(encodeURIComponent).join('/'));
      url.searchParams.set('enableJobDescriptionSnippet', 'true');
      const payload = record(await fetchJson(url, { Authorization: 'Bearer ' + token }));
      requestBudget--;
      if (!payload || !Array.isArray(payload.Jobs) || payload.Jobs.length > pageSize) {
        const message = stringValue(payload?.ErrorMessage);
        throw new Error(message ? 'CareerOneStop: ' + message.slice(0, 180) : 'CareerOneStop response did not match the expected format.');
      }
      const items = payload.Jobs;
      if (diagnostics) diagnostics.recordsSeen += items.length;
      let freshCount = 0;
      for (const value of items) {
        const item = record(value);
        const id = stringValue(item?.JvId);
        const title = stringValue(item?.JobTitle);
        const employer = stringValue(item?.Company);
        if (!item || !id || !title || !employer) {
          if (diagnostics) diagnostics.recordsRejected++;
          continue;
        }
        if (seenIds.has(id)) {
          if (diagnostics) diagnostics.recordsDeduplicated++;
          continue;
        }
        seenIds.add(id);
        freshCount++;
        const rawDate = stringValue(item.AcquisitionDate);
        const parsedDate = rawDate ? Date.parse(rawDate) : NaN;
        const link = safeUrl(item.URL);
        jobs.set(id, {
          sourceJobId: id, title, employerName: employer,
          locationText: stringValue(item.Location),
          employmentType: null, employmentRelationship: null, workArrangement: null,
          descriptionText: textValue(item.DescriptionSnippet),
          postedAt: Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : null,
          sourceUrl: link, applyUrl: link, isGovernment: isGovernmentEmployer(employer)
        });
      }
      const total = Number(payload.TotalJobCount);
      if (items.length < pageSize || freshCount === 0 || (Number.isFinite(total) && total > 0 && (page + 1) * pageSize >= total)) break;
    }
    if (requestBudget <= 0) break;
  }
  return [...jobs.values()];
}

function ashbyHourlyPayRange(value: unknown): { minCents: number; maxCents: number } | null {
  const compensation = record(value);
  if (!compensation) return null;
  const summary = Array.isArray(compensation.summaryComponents) ? compensation.summaryComponents : [];
  const tiers = Array.isArray(compensation.compensationTiers)
    ? compensation.compensationTiers.flatMap((tier) => {
        const components = record(tier)?.components;
        return Array.isArray(components) ? components : [];
      })
    : [];
  for (const entry of [...summary, ...tiers]) {
    const component = record(entry);
    if (!component || stringValue(component.compensationType)?.toLowerCase() !== 'salary') continue;
    if (stringValue(component.currencyCode)?.toUpperCase() !== 'USD') continue;
    if (!stringValue(component.interval)?.toLowerCase().includes('hour')) continue;
    const min = typeof component.minValue === 'number' ? component.minValue : Number(component.minValue);
    const max = typeof component.maxValue === 'number' ? component.maxValue : Number(component.maxValue);
    if (Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max >= min) {
      return { minCents: Math.round(min * 100), maxCents: Math.round(max * 100) };
    }
  }
  return null;
}

export async function fetchAshby(config: SourceConfig): Promise<RemoteJob[]> {
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(config.identifier)) {
    throw new Error('Invalid Ashby job board identifier.');
  }
  const url = new URL('https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(config.identifier));
  url.searchParams.set('includeCompensation', 'true');
  const payload = z.object({ jobs: z.array(z.unknown()).max(1000) }).passthrough().safeParse(await fetchJson(url));
  if (!payload.success) throw new Error('Ashby response did not match the expected format.');
  return payload.data.jobs.flatMap((item) => {
    const job = record(item);
    const title = stringValue(job?.title);
    const jobUrl = safeUrl(job?.jobUrl);
    const applyUrl = safeUrl(job?.applyUrl);
    const identityUrl = jobUrl ?? applyUrl;
    if (!title || job?.isListed === false || !identityUrl) return [];
    const urlPath = (() => {
      try { return new URL(identityUrl).pathname.split('/').findLast(Boolean) ?? identityUrl; }
      catch { return identityUrl; }
    })();
    const secondary = Array.isArray(job?.secondaryLocations)
      ? job.secondaryLocations.map((entry) => stringValue(record(entry)?.location)).filter(Boolean)
      : [];
    const location = stringValue(job?.location) ?? '';
    const resolvedLocationText = [...new Set([location, ...secondary].filter(Boolean))].join(' · ') || null;
    const workplace = stringValue(job?.workplaceType);
    const workArrangement = workplace
      ? (workplace.toLowerCase().includes('remote') ? 'remote' : workplace.toLowerCase().includes('hybrid') ? 'hybrid' : workplace.toLowerCase().includes('onsite') || workplace.toLowerCase().includes('on site') ? 'onsite' : null)
      : job?.isRemote === true ? 'remote' : null;
    const description = textValue(job?.descriptionPlain) ?? textValue(job?.descriptionHtml);
    return [{
      sourceJobId: urlPath,
      title,
      employerName: config.displayName,
      locationText: resolvedLocationText,
      employmentType: employmentType(stringValue(job?.employmentType)),
      employmentRelationship: relationship(stringValue(job?.employmentType)),
      workArrangement,
      descriptionText: description,
      postedAt: stringValue(job?.publishedAt),
      sourceUrl: jobUrl,
      applyUrl: applyUrl ?? jobUrl,
      hourlyPayRange: ashbyHourlyPayRange(job?.compensation)
    }];
  });
}

export async function fetchSmartRecruiters(config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(config.identifier)) {
    throw new Error('Invalid SmartRecruiters company identifier.');
  }
  const base = 'https://api.smartrecruiters.com/v1/companies/' + encodeURIComponent(config.identifier) + '/postings';
  const query = [phrase(options), options.locationLabel.trim()].filter(Boolean).join(' ').slice(0, 100);
  const postings: Array<{ id: string; title: string; listRecord: Record<string, unknown> }> = [];
  for (let page = 0; page < 5; page++) {
    const listUrl = new URL(base);
    listUrl.searchParams.set('limit', '50');
    listUrl.searchParams.set('offset', String(page * 50));
    if (query) listUrl.searchParams.set('q', query);
    const payload = z.object({ content: z.array(z.unknown()).max(50), totalFound: z.number().int().nonnegative().optional() }).passthrough().safeParse(await fetchJson(listUrl));
    if (!payload.success) throw new Error('SmartRecruiters response did not match the expected format.');
    if (diagnostics) diagnostics.recordsSeen += payload.data.content.length;
    postings.push(...payload.data.content.flatMap((item) => {
      const posting = record(item);
      const id = stringValue(posting?.id) ?? stringValue(posting?.uuid);
      const title = stringValue(posting?.name);
      if (!posting || !id || !title) {
        if (diagnostics) diagnostics.recordsRejected++;
        return [];
      }
      return [{ id, title, listRecord: posting }];
    }));
    const totalFound = payload.data.totalFound;
    if (payload.data.content.length < 50 || totalFound !== undefined && (page + 1) * 50 >= totalFound) break;
  }
  const jobs: RemoteJob[] = [];
  const detailLimit = 40;
  for (let offset = 0; offset < postings.length; offset += 4) {
    const batch = await Promise.all(postings.slice(offset, offset + 4).map(async (posting, index) => {
      let detail: Record<string, unknown> | null = null;
      try {
        if (offset + index < detailLimit) detail = record(await fetchJson(new URL(base + '/' + encodeURIComponent(posting.id))));
      } catch {
        // Keep the public list record when a detail endpoint is unavailable.
      }
      const list = posting.listRecord;
      const data = detail ?? list;
      const companyName = stringValue(record(data.company)?.name) ?? config.displayName;
      const title = stringValue(data.name) ?? posting.title;
      const location = record(data.location) ?? record(list.location);
      const locationParts = [
        stringValue(location?.city),
        stringValue(location?.region),
        stringValue(location?.country)
      ].filter(Boolean);
      const resolvedLocationText = locationParts.join(', ') || null;
      const sections = record(record(data.jobAd)?.sections);
      const description = sections
        ? Object.entries(sections).flatMap(([key, sectionValue]) => {
            const section = record(sectionValue);
            const sectionText = stringValue(section?.text);
            if (!sectionText) return [];
            return [(stringValue(section?.title) ?? key) + '\n' + sectionText];
          }).join('\n\n')
        : '';
      const url = safeUrl(data.applyUrl) ?? safeUrl(list.ref) ??
        safeUrl('https://jobs.smartrecruiters.com/' + encodeURIComponent(config.identifier) + '/' + encodeURIComponent(posting.id));
      if (!title || !url) return null;
      const type = stringValue(record(data.typeOfEmployment)?.label) ??
        stringValue(record(list.typeOfEmployment)?.label);
      return {
        sourceJobId: posting.id,
        title,
        employerName: companyName,
        locationText: resolvedLocationText ?? stringValue(record(list.location)?.city),
        employmentType: employmentType(type),
        employmentRelationship: relationship(type),
        workArrangement: location?.remote === true ? 'remote' : null,
        descriptionText: textValue(description),
        postedAt: stringValue(data.releasedDate) ?? stringValue(list.releasedDate),
        sourceUrl: safeUrl(data.jobAdUrl) ?? safeUrl(data.jobUrl) ?? url,
        applyUrl: url
      } satisfies RemoteJob;
    }));
    jobs.push(...batch.filter((job): job is NonNullable<typeof job> => job !== null));
  }
  return jobs;
}


function boardIdentifier(value: string, provider: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(value)) {
    throw new Error('Invalid ' + provider + ' board identifier.');
  }
  return value;
}

function publishedDate(value: unknown): string | null {
  const raw = stringValue(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function workplaceFromText(value: string): string | null {
  if (/\bhybrid\b/i.test(value)) return 'hybrid';
  if (/\b(remote|work from home|wfh|distributed|anywhere)\b/i.test(value)) return 'remote';
  return null;
}

function locationText(value: unknown): string | null {
  const location = record(value);
  if (!location) return stringValue(value);
  const name = stringValue(location.name);
  if (name) return name;
  const country = record(location.country);
  return [
    stringValue(location.city),
    stringValue(location.region),
    stringValue(country?.name) ?? stringValue(location.country_code)
  ].filter(Boolean).join(', ') || null;
}

export async function fetchBreezy(config: SourceConfig): Promise<RemoteJob[]> {
  const identifier = boardIdentifier(config.identifier, 'Breezy');
  const payload = z.array(z.unknown()).max(5000).safeParse(
    await fetchJson(new URL('https://' + encodeURIComponent(identifier) + '.breezy.hr/json'))
  );
  if (!payload.success) throw new Error('Breezy response did not match the expected format.');
  return payload.data.flatMap((item) => {
    const job = record(item);
    const id = stringValue(job?.id) ?? stringValue(job?.friendly_id);
    const title = stringValue(job?.name);
    if (!id || !title) return [];
    const location = locationText(job?.location);
    const type = stringValue(record(job?.type)?.name);
    const url = safeUrl(job?.url);
    return [{
      sourceJobId: id,
      title,
      employerName: config.displayName,
      locationText: location,
      employmentType: employmentType(type),
      employmentRelationship: relationship(type),
      workArrangement: workplaceFromText([location, title].filter(Boolean).join(' ')),
      descriptionText: textValue(job?.description),
      postedAt: publishedDate(job?.published_date),
      sourceUrl: url,
      applyUrl: url
    }];
  });
}

export async function fetchRecruitee(config: SourceConfig): Promise<RemoteJob[]> {
  const identifier = boardIdentifier(config.identifier, 'Recruitee');
  const payload = z.object({ offers: z.array(z.unknown()).max(5000) }).passthrough().safeParse(
    await fetchJson(new URL('https://' + encodeURIComponent(identifier) + '.recruitee.com/api/offers/'))
  );
  if (!payload.success) throw new Error('Recruitee response did not match the expected format.');
  return payload.data.offers.flatMap((item) => {
    const job = record(item);
    const id = job?.id === undefined || job.id === null ? stringValue(job?.slug) : String(job.id);
    const title = stringValue(job?.title);
    if (!id || !title) return [];
    const location = locationText(job?.location) ??
      ([stringValue(job?.city), stringValue(job?.country_code)].filter(Boolean).join(', ') || null);
    const type = stringValue(job?.employment_type_code);
    const url = safeUrl(job?.careers_url) ?? safeUrl(job?.url);
    return [{
      sourceJobId: id,
      title,
      employerName: config.displayName,
      locationText: location,
      employmentType: employmentType(type),
      employmentRelationship: relationship(type),
      workArrangement: workplaceFromText([location, title].filter(Boolean).join(' ')),
      descriptionText: textValue(job?.description),
      postedAt: publishedDate(job?.published_at),
      sourceUrl: url,
      applyUrl: url
    }];
  });
}

export async function fetchTeamtailor(config: SourceConfig): Promise<RemoteJob[]> {
  const identifier = boardIdentifier(config.identifier, 'Teamtailor');
  const payload = z.object({ items: z.array(z.unknown()).max(5000) }).passthrough().safeParse(
    await fetchJson(new URL('https://' + encodeURIComponent(identifier) + '.teamtailor.com/jobs.json'))
  );
  if (!payload.success) throw new Error('Teamtailor response did not match the expected format.');
  return payload.data.items.flatMap((item) => {
    const job = record(item);
    const id = job?.id === undefined || job?.id === null ? null : String(job.id);
    const title = stringValue(job?.title);
    if (!id || !title) return [];
    // oxlint-disable-next-line eslint/no-underscore-dangle -- required external runtime or provider field name.
const jobPosting = record(job?._jobposting);
    const jobLocations = Array.isArray(jobPosting?.jobLocation) ? jobPosting.jobLocation : [];
    const firstLocation = record(jobLocations[0]);
    const address = record(firstLocation?.address);
    const location = [
      stringValue(address?.addressLocality),
      stringValue(address?.addressRegion),
      stringValue(address?.addressCountry)
    ].filter(Boolean).join(', ') || null;
    const url = safeUrl(job?.url);
    const type = stringValue(jobPosting?.employmentType);
    return [{
      sourceJobId: id,
      title,
      employerName: config.displayName,
      locationText: location,
      employmentType: employmentType(type),
      employmentRelationship: relationship(type),
      workArrangement: workplaceFromText([location, title].filter(Boolean).join(' ')),
      descriptionText: textValue(job?.content_html),
      postedAt: publishedDate(job?.date_published) ?? publishedDate(jobPosting?.datePosted),
      sourceUrl: url,
      applyUrl: url
    }];
  });
}


function workdayBoard(value: string): { host: string; tenant: string; site: string } | null {
  const match = /^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/([a-z0-9_-]+)$/i.exec(value);
  if (!match) return null;
  const tenant = match[1];
  const workdayNode = match[2];
  const site = match[3];
  if (!tenant || !workdayNode || !site) return null;
  return {
    host: tenant + '.' + workdayNode + '.myworkdayjobs.com',
    tenant,
    site
  };
}

function relativeWorkdayDate(value: unknown): string | null {
  const raw = stringValue(value);
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isFinite(parsed.getTime())) return parsed.toISOString();
  const match = /^posted\s+(today|yesterday|\d+\+?\s+days?\s+ago)$/i.exec(raw);
  if (!match) return null;
  const label = match[1]?.toLowerCase();
  if (!label) return null;
  const days = label === 'today' ? 0 : label === 'yesterday' ? 1 : Number.parseInt(label, 10);
  return Number.isFinite(days) ? new Date(Date.now() - days * 86_400_000).toISOString() : null;
}

function workdayLocation(value: unknown): string | null {
  const location = record(value);
  return stringValue(value) ?? stringValue(location?.descriptor) ?? stringValue(location?.name);
}


function safeWorkableUrl(value: unknown): string | null {
  const normalized = safeUrl(value);
  if (!normalized) return null;
  const hostname = new URL(normalized).hostname.toLowerCase();
  return hostname === 'apply.workable.com' || hostname === 'www.workable.com' ? normalized : null;
}

function workableLocation(job: Record<string, unknown>): string | null {
  const parts = ['city', 'state', 'country']
    .map((key) => stringValue(job[key]))
    .filter((value): value is string => Boolean(value));
  if (parts.length) return [...new Set(parts)].join(', ');
  const location = record(job.location);
  return stringValue(location?.location_str)
    ?? stringValue(location?.name)
    ?? null;
}

function isoDate(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const timestamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

async function fetchWorkablePayload(account: string): Promise<unknown> {
  const url = new URL('https://www.workable.com/api/accounts/' + encodeURIComponent(account));
  url.searchParams.set('details', 'true');
  const { response } = await fetchPinnedPublicWithRedirects(
    url,
    {
      headers: { accept: 'application/json', 'user-agent': 'Maxer/0.1 (local job search)' },
      signal: AbortSignal.timeout(15000)
    },
    3,
    (target) => {
      if (target.protocol !== 'https:' || target.port || target.username || target.password ||
          target.searchParams.get('details') !== 'true' || target.hash) return false;
      return (target.hostname === 'www.workable.com' &&
          target.pathname === '/api/accounts/' + encodeURIComponent(account)) ||
        (target.hostname === 'apply.workable.com' &&
          target.pathname === '/api/v1/widget/accounts/' + encodeURIComponent(account));
    }
  ).catch((error: unknown) => {
    if (error instanceof Error && error.message === 'The download redirected to an untrusted host.') {
      throw new Error('Workable redirected outside its documented public job feed.');
    }
    throw error;
  });
  if (!response.ok) throw new Error('Workable returned HTTP ' + response.status + '.');
  if (Number(response.headers.get('content-length') ?? 0) > 5 * 1024 * 1024) {
    throw new Error('Workable response exceeded the size limit.');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Workable returned an empty response.');
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > 5 * 1024 * 1024) {
      await reader.cancel();
      throw new Error('Workable response exceeded the size limit.');
    }
    body += decoder.decode(part.value, { stream: true });
  }
  try { return JSON.parse(body + decoder.decode()) as unknown; }
  catch { throw new Error('Workable returned invalid JSON.'); }
}

export async function fetchWorkable(config: SourceConfig): Promise<RemoteJob[]> {
  const account = config.identifier.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(account)) {
    throw new Error('Invalid Workable account identifier.');
  }
  const payload = record(await fetchWorkablePayload(account));
  if (!Array.isArray(payload?.jobs) || payload.jobs.length > 5000) {
    throw new Error('Workable response did not match the expected job-list format.');
  }
  const employer = stringValue(payload.name) ?? config.displayName;
  return payload.jobs.flatMap((value): RemoteJob[] => {
    const job = record(value);
    const title = stringValue(job?.title);
    const code = stringValue(job?.shortcode) ?? stringValue(job?.code);
    if (!job || !title || !code) return [];
    const sourceUrl = safeWorkableUrl(job.url)
      ?? safeWorkableUrl(job.shortlink)
      ?? 'https://apply.workable.com/' + encodeURIComponent(account) + '/j/' + encodeURIComponent(code);
    const applyUrl = safeWorkableUrl(job.application_url) ?? safeWorkableUrl(job.url) ?? sourceUrl;
    const workplace = stringValue(job.workplace_type);
    const location = workableLocation(job);
    return [{
      sourceJobId: account + ':' + code,
      title,
      employerName: employer,
      locationText: location,
      employmentType: employmentType(stringValue(job.employment_type)),
      employmentRelationship: relationship(stringValue(job.employment_type)),
      workArrangement: workplaceFromText(workplace ?? '')
        ?? (/on[_ -]?site/i.test(workplace ?? '') ? 'onsite'
          : job.telecommuting === true ? 'remote' : workplaceFromText(location ?? '')),
      descriptionText: textValue(job.description),
      postedAt: isoDate(job.published_on) ?? isoDate(job.created_at),
      sourceUrl,
      applyUrl
    }];
  });
}

function decodeXmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
      const normalized = entity.toLowerCase();
      if (normalized === 'amp') return '&';
      if (normalized === 'lt') return '<';
      if (normalized === 'gt') return '>';
      if (normalized === 'quot') return '"';
      if (normalized === 'apos') return "'";
      const codePoint = normalized.startsWith('#x')
        ? Number.parseInt(normalized.slice(2), 16)
        : Number.parseInt(normalized.slice(1), 10);
      if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff || codePoint >= 0xd800 && codePoint <= 0xdfff) {
        return match;
      }
      return String.fromCodePoint(codePoint);
    });
}

function xmlElement(value: string, name: string): string | null {
  const expression = new RegExp('<' + name + '\\b[^>]*>([\\s\\S]*?)<\\/' + name + '\\s*>', 'i');
  const match = expression.exec(value);
  return match ? decodeXmlText(match[1] ?? '').trim() || null : null;
}

function xmlElements(value: string, name: string): string[] {
  const expression = new RegExp('<' + name + '\\b[^>]*>([\\s\\S]*?)<\\/' + name + '\\s*>', 'gi');
  return [...value.matchAll(expression)].map((match) => match[1] ?? '');
}

async function fetchPersonioXml(account: string): Promise<string> {
  let response: { body: string; contentType: string | null };
  try {
    response = await fetchTextWithCache('https://' + account + '.jobs.personio.de/xml?language=en', {
      headers: { accept: 'application/xml, text/xml;q=0.9', 'user-agent': 'Maxer/0.1 (local job search)' },
      errorLabel: 'source',
      maxResponseBytes: 5 * 1024 * 1024
    });
  } catch (error) {
    if (error instanceof Error && ['HTTP 401.', 'HTTP 403.', 'HTTP 429.'].some((status) => error.message.includes(status))) {
      throw new Error('Personio denied or throttled the request. Access denials and rate limits are never bypassed.', { cause: error });
    }
    throw error;
  }
  const contentType = response.contentType?.toLowerCase() ?? '';
  if (contentType && !(contentType.includes('xml') || contentType.includes('text/plain'))) {
    throw new Error('Personio returned an unsupported content type.');
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(response.body)) {
    throw new Error('Personio XML with document type or entity declarations is not supported.');
  }
  return response.body;
}

function personioDescription(position: string): string | null {
  const sections = xmlElements(xmlElement(position, 'jobDescriptions') ?? '', 'jobDescription')
    .flatMap((section) => {
      const name = xmlElement(section, 'name');
      const value = xmlElement(section, 'value');
      const description = textValue(value);
      if (!description) return [];
      return [name ? name + '\n' + description : description];
    });
  return sections.length ? sections.join('\n\n').slice(0, 100000) : null;
}

export async function fetchPersonio(config: SourceConfig): Promise<RemoteJob[]> {
  const account = config.identifier.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(account)) {
    throw new Error('Invalid Personio account identifier.');
  }
  const body = await fetchPersonioXml(account);
  const positions = xmlElements(body, 'position');
  if (positions.length > 2500) throw new Error('Personio returned more than 2,500 job postings.');
  return positions.flatMap((position): RemoteJob[] => {
    const id = xmlElement(position, 'id');
    const title = xmlElement(position, 'name');
    if (!id || !(/^\d{1,20}$/.test(id)) || !title) return [];
    const employment = xmlElement(position, 'employmentType');
    const schedule = xmlElement(position, 'schedule');
    const workType = [employment, schedule].filter(Boolean).join(' ');
    const office = xmlElement(position, 'office');
    const company = xmlElement(position, 'subcompany');
    const url = 'https://' + account + '.jobs.personio.de/job/' + encodeURIComponent(id) + '?language=en';
    return [{
      sourceJobId: id,
      title: title.slice(0, 500),
      employerName: company || config.displayName,
      locationText: office,
      employmentType: employmentType(workType),
      employmentRelationship: relationship(employment),
      workArrangement: workplaceFromText(workType + ' ' + (office ?? '')),
      descriptionText: personioDescription(position),
      postedAt: isoDate(xmlElement(position, 'createdAt')),
      sourceUrl: url,
      applyUrl: url
    }];
  });
}

export async function fetchWorkday(config: SourceConfig, options: SourceSearchOptions, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = workdayBoard(config.identifier);
  if (!board) throw new Error('Invalid Workday board host and site identifier.');
  const origin = 'https://' + board.host;
  const listUrl = new URL(origin + '/wday/cxs/' + board.tenant + '/' + board.site + '/jobs');
  const postings: unknown[] = [];
  for (let page = 0; page < 5; page++) {
    const payload = record(await fetchJson(listUrl, { 'content-type': 'application/json' }, {
      method: 'POST',
      body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: page * 20, searchText: phrase(options) })
    }));
    if (!Array.isArray(payload?.jobPostings) || payload.jobPostings.length > 20) {
      throw new Error('Workday response did not match the expected job-list format.');
    }
    if (diagnostics) diagnostics.recordsSeen += payload.jobPostings.length;
    postings.push(...payload.jobPostings);
    const total = Number(payload.total);
    if (payload.jobPostings.length < 20 || Number.isFinite(total) && total > 0 && postings.length >= total) break;
  }
  const jobs: RemoteJob[] = [];
  const detailLimit = 40;
  for (let offset = 0; offset < postings.length; offset += 4) {
    const batch = await Promise.all(postings.slice(offset, offset + 4).map(async (value, index): Promise<RemoteJob | null> => {
      const posting = record(value);
      const externalPath = stringValue(posting?.externalPath);
      if (!posting || !externalPath || externalPath.includes('..') || externalPath.includes('?') || externalPath.includes('#')) {
        if (diagnostics) diagnostics.recordsRejected++;
        return null;
      }
      let jobUrl: URL;
      try {
        jobUrl = new URL(externalPath, origin);
        if (jobUrl.origin !== origin || !jobUrl.pathname.startsWith('/job/')) return null;
      } catch {
        return null;
      }
      let info: Record<string, unknown> | null = null;
      const detailUrl = new URL('/wday/cxs/' + board.tenant + '/' + board.site + jobUrl.pathname, origin);
      try {
        if (offset + index < detailLimit) {
          const detail = record(await fetchJson(detailUrl));
          info = record(detail?.jobPostingInfo);
        }
      } catch {
        // The list result remains usable when an individual detail request fails.
      }
      const title = stringValue(info?.title) ?? stringValue(posting.title);
      if (!title) {
        if (diagnostics) diagnostics.recordsRejected++;
        return null;
      }
      const bullets = Array.isArray(posting.bulletFields)
        ? posting.bulletFields.filter((item): item is string => typeof item === 'string').join(' ')
        : '';
      const type = stringValue(info?.timeType) ?? bullets;
      const locations = [
        workdayLocation(info?.location),
        ...(Array.isArray(info?.additionalLocations) ? info.additionalLocations.map(workdayLocation) : [])
      ].filter((item): item is string => Boolean(item));
      const location = [...new Set(locations)].join(' · ') || stringValue(posting.locationsText);
      const sourceJobId = stringValue(info?.jobReqId) ?? externalPath.split('/').at(-1) ?? jobUrl.pathname;
      const description = textValue(info?.jobDescription);
      const arrangement = workplaceFromText([
        stringValue(info?.workplaceType),
        description
      ].filter((item): item is string => Boolean(item)).join(' '));
      return {
        sourceJobId,
        title,
        employerName: stringValue(info?.companyName) ?? config.displayName,
        locationText: location,
        employmentType: employmentType(type),
        employmentRelationship: relationship(type),
        workArrangement: arrangement,
        descriptionText: description,
        postedAt: relativeWorkdayDate(posting.postedOn),
        sourceUrl: jobUrl.toString(),
        applyUrl: safeUrl(info?.externalUrl) ?? jobUrl.toString()
      };
    }));
    jobs.push(...batch.filter((job): job is RemoteJob => job !== null));
  }
  return jobs;
}
