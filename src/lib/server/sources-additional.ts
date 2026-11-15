import { z } from 'zod';
import type { RemoteJob, SourceConfig } from './sources.js';
import type { SourceSearchOptions } from './sources.js';
import { normalizeJobDescription } from '#lib/job-content.js';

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
async function fetchJson(url: URL, headers: Record<string, string> = {}, init: Pick<RequestInit, 'method' | 'body'> = {}): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: { accept: 'application/json', 'user-agent': 'Maxer/0.1 (local-first job search)', ...headers },
    signal: AbortSignal.timeout(15000),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('Job provider returned HTTP ' + response.status + '.');
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > 5 * 1024 * 1024) throw new Error('Job provider response exceeded the size limit.');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Job provider returned an empty response.');
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > 5 * 1024 * 1024) {
      await reader.cancel();
      throw new Error('Job provider response exceeded the size limit.');
    }
    body += decoder.decode(part.value, { stream: true });
  }
  try { return JSON.parse(body + decoder.decode()) as unknown; }
  catch { throw new Error('Job provider returned invalid JSON.'); }
}
function phrase(options: SourceSearchOptions): string {
  const query = options.searchQuery.trim();
  const targetTitles = [...new Set(options.targetTitles.map((title) => title.trim()).filter(Boolean))];
  return (query || targetTitles.slice(0, 3).join(' ')).slice(0, 100);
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

export async function fetchAdzuna(config: SourceConfig, options: SourceSearchOptions): Promise<RemoteJob[]> {
  const appId = process.env.ADZUNA_APP_ID?.trim();
  const appKey = process.env.ADZUNA_APP_KEY?.trim();
  if (!appId || !appKey) throw new Error('Set ADZUNA_APP_ID and ADZUNA_APP_KEY to enable this source.');
  const country = /^[a-z]{2}$/i.test(config.identifier) ? config.identifier.toLowerCase() : 'us';
  const url = new URL('https://api.adzuna.com/v1/api/jobs/' + country + '/search/1');
  url.searchParams.set('app_id', appId);
  url.searchParams.set('app_key', appKey);
  url.searchParams.set('results_per_page', '100');
  url.searchParams.set('content-type', 'application/json');
  const query = phrase(options);
  if (query) url.searchParams.set('what', query);
  if (options.locationLabel.trim()) url.searchParams.set('where', options.locationLabel.trim().slice(0, 100));
  const payload = z.object({ results: z.array(z.unknown()).max(100) }).passthrough().safeParse(await fetchJson(url));
  if (!payload.success) throw new Error('Adzuna response did not match the expected format.');
  return payload.data.results.flatMap((item) => {
    const job = record(item);
    const company = stringValue(record(job?.company)?.display_name);
    const title = stringValue(job?.title);
    const id = job?.id;
    if ((typeof id !== 'string' && typeof id !== 'number') || !title || !company) return [];
    const location = stringValue(record(job?.location)?.display_name);
    const link = safeUrl(job?.redirect_url);
    return [{
      sourceJobId: String(id), title, employerName: company, locationText: location,
      employmentType: employmentType(stringValue(job?.contract_time)),
      employmentRelationship: relationship(stringValue(job?.contract_type)),
      workArrangement: /remote/i.test(location ?? '') ? 'remote' : null,
      descriptionText: textValue(job?.description), postedAt: stringValue(job?.created),
      sourceUrl: link, applyUrl: link
    }];
  });
}

export async function fetchUsaJobs(_config: SourceConfig, options: SourceSearchOptions): Promise<RemoteJob[]> {
  const apiKey = process.env.USAJOBS_API_KEY?.trim();
  const email = process.env.USAJOBS_USER_AGENT_EMAIL?.trim();
  if (!apiKey || !email) throw new Error('Set USAJOBS_API_KEY and USAJOBS_USER_AGENT_EMAIL to enable this source.');
  const url = new URL('https://data.usajobs.gov/api/Search');
  url.searchParams.set('ResultsPerPage', '100');
  url.searchParams.set('Fields', 'Full');
  url.searchParams.set('WhoMayApply', 'Public');
  const query = phrase(options);
  if (query) url.searchParams.set('Keyword', query);
  if (options.locationLabel.trim()) url.searchParams.set('LocationName', options.locationLabel.trim().slice(0, 100));
  const payload = await fetchJson(url, {
    'User-Agent': email,
    'Authorization-Key': apiKey
  });
  const search = record(record(payload)?.SearchResult);
  const items = search?.SearchResultItems;
  if (!Array.isArray(items) || items.length > 500) throw new Error('USAJOBS response did not match the expected format.');
  return items.flatMap((item) => {
    const descriptor = record(record(item)?.MatchedObjectDescriptor);
    const id = stringValue(descriptor?.PositionID) ?? stringValue(record(item)?.MatchedObjectId);
    const title = stringValue(descriptor?.PositionTitle);
    const company = stringValue(descriptor?.OrganizationName) ?? stringValue(descriptor?.DepartmentName);
    if (!id || !title || !company) return [];
    const schedule = Array.isArray(descriptor?.PositionSchedule)
      ? descriptor.PositionSchedule.map((v) => stringValue(record(v)?.Name)).filter(Boolean).join(' ')
      : '';
    const offering = Array.isArray(descriptor?.PositionOfferingType)
      ? descriptor.PositionOfferingType.map((v) => stringValue(record(v)?.Name)).filter(Boolean).join(' ')
      : '';
    const details = record(record(descriptor?.UserArea)?.Details);
    const location = stringValue(descriptor?.PositionLocationDisplay);
    const link = safeUrl(descriptor?.PositionURI);
    const description = [stringValue(details?.JobSummary), stringValue(details?.MajorDuties), stringValue(descriptor?.QualificationSummary)].filter(Boolean).join(' ');
    return [{
      sourceJobId: id, title, employerName: company, locationText: location,
      employmentType: employmentType(schedule), employmentRelationship: relationship(offering),
      workArrangement: /remote/i.test(location ?? '') ? 'remote' : null,
      descriptionText: textValue(description), postedAt: stringValue(descriptor?.PublicationStartDate),
      sourceUrl: link, applyUrl: link
    }];
  });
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
      try { return new URL(identityUrl).pathname.split('/').filter(Boolean).at(-1) ?? identityUrl; }
      catch { return identityUrl; }
    })();
    const secondary = Array.isArray(job?.secondaryLocations)
      ? job.secondaryLocations.map((entry) => stringValue(record(entry)?.location)).filter(Boolean)
      : [];
    const location = stringValue(job?.location) ?? '';
    const locationText = [...new Set([location, ...secondary].filter(Boolean))].join(' · ') || null;
    const workplace = stringValue(job?.workplaceType);
    const workArrangement = workplace
      ? (workplace.toLowerCase().includes('remote') ? 'remote' : workplace.toLowerCase().includes('hybrid') ? 'hybrid' : workplace.toLowerCase().includes('onsite') || workplace.toLowerCase().includes('on site') ? 'onsite' : null)
      : job?.isRemote === true ? 'remote' : null;
    const description = textValue(job?.descriptionPlain) ?? textValue(job?.descriptionHtml);
    return [{
      sourceJobId: urlPath,
      title,
      employerName: config.displayName,
      locationText,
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

export async function fetchSmartRecruiters(config: SourceConfig, options: SourceSearchOptions): Promise<RemoteJob[]> {
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(config.identifier)) {
    throw new Error('Invalid SmartRecruiters company identifier.');
  }
  const base = 'https://api.smartrecruiters.com/v1/companies/' + encodeURIComponent(config.identifier) + '/postings';
  const listUrl = new URL(base);
  listUrl.searchParams.set('limit', '50');
  listUrl.searchParams.set('offset', '0');
  const query = [phrase(options), options.locationLabel.trim()].filter(Boolean).join(' ').slice(0, 100);
  if (query) listUrl.searchParams.set('q', query);
  const payload = z.object({ content: z.array(z.unknown()).max(100) }).passthrough().safeParse(await fetchJson(listUrl));
  if (!payload.success) throw new Error('SmartRecruiters response did not match the expected format.');
  const postings = payload.data.content.flatMap((item) => {
    const posting = record(item);
    const id = stringValue(posting?.id) ?? stringValue(posting?.uuid);
    const title = stringValue(posting?.name);
    if (!posting || !id || !title) return [];
    return [{ id, title, listRecord: posting }];
  });
  const jobs: RemoteJob[] = [];
  for (let offset = 0; offset < postings.length; offset += 5) {
    const batch = await Promise.all(postings.slice(offset, offset + 5).map(async (posting) => {
      try {
        const detailUrl = new URL(base + '/' + encodeURIComponent(posting.id));
        const detail = record(await fetchJson(detailUrl));
        if (!detail) return null;
      const companyName = stringValue(record(detail.company)?.name) ?? config.displayName;
      const title = stringValue(detail.name) ?? posting.title;
      const location = record(detail.location) ?? record(posting.listRecord.location);
      const locationParts = [
        stringValue(location?.city),
        stringValue(location?.region),
        stringValue(location?.country)
      ].filter(Boolean);
      const locationText = locationParts.join(', ') || null;
      const sections = record(record(detail.jobAd)?.sections);
      const description = sections
        ? Object.entries(sections).flatMap(([key, value]) => {
            const section = record(value);
            const text = stringValue(section?.text);
            if (!text) return [];
            return [(stringValue(section?.title) ?? key) + '\n' + text];
          }).join('\n\n')
        : '';
      const url = safeUrl(detail.applyUrl);
      if (!title || !url) return null;
      const type = stringValue(record(detail.typeOfEmployment)?.label) ??
        stringValue(record(posting.listRecord.typeOfEmployment)?.label);
      return {
        sourceJobId: posting.id,
        title,
        employerName: companyName,
        locationText: locationText ?? stringValue(record(posting.listRecord.location)?.city),
        employmentType: employmentType(type),
        employmentRelationship: relationship(type),
        workArrangement: location?.remote === true ? 'remote' : null,
        descriptionText: textValue(description),
        postedAt: stringValue(detail.releasedDate) ?? stringValue(posting.listRecord.releasedDate),
        sourceUrl: safeUrl(detail.jobAdUrl) ?? safeUrl(detail.jobUrl) ?? url,
        applyUrl: url
        } satisfies RemoteJob;
      } catch {
        return null;
      }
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
  return { host: match[1] + '.' + match[2] + '.myworkdayjobs.com', tenant: match[1], site: match[3] };
}

function oracleBoard(value: string): { host: string; site: string } | null {
  const match = /^([a-z0-9-]+\.fa\.[a-z0-9-]+\.oraclecloud\.com)\/(CX(?:_\d+)?)$/i.exec(value);
  if (!match) return null;
  return { host: match[1], site: match[2] };
}

function relativeWorkdayDate(value: unknown): string | null {
  const raw = stringValue(value);
  if (!raw) return null;
  const explicit = new Date(raw);
  if (Number.isFinite(explicit.getTime())) return explicit.toISOString();
  const match = /^posted\s+(today|yesterday|\d+\+?\s+days?\s+ago)$/i.exec(raw);
  if (!match) return null;
  const label = match[1].toLowerCase();
  const days = label === 'today' ? 0 : label === 'yesterday' ? 1 : Number.parseInt(label, 10);
  return Number.isFinite(days) ? new Date(Date.now() - days * 86_400_000).toISOString() : null;
}

function workdayLocation(value: unknown): string | null {
  const location = record(value);
  return stringValue(value) ?? stringValue(location?.descriptor) ?? stringValue(location?.name);
}

export async function fetchWorkday(config: SourceConfig, options: SourceSearchOptions): Promise<RemoteJob[]> {
  const board = workdayBoard(config.identifier);
  if (!board) throw new Error('Invalid Workday board host and site identifier.');
  const origin = 'https://' + board.host;
  const listUrl = new URL(origin + '/wday/cxs/' + board.tenant + '/' + board.site + '/jobs');
  const listPayload = record(await fetchJson(listUrl, { 'content-type': 'application/json' }, {
    method: 'POST',
    body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: phrase(options) })
  }));
  if (!Array.isArray(listPayload?.jobPostings) || listPayload.jobPostings.length > 20) {
    throw new Error('Workday response did not match the expected job-list format.');
  }
  const postings = listPayload.jobPostings;
  const jobs: RemoteJob[] = [];
  for (let offset = 0; offset < postings.length; offset += 4) {
    const batch = await Promise.all(postings.slice(offset, offset + 4).map(async (value) => {
      const posting = record(value);
      const externalPath = stringValue(posting?.externalPath);
      if (!posting || !externalPath || externalPath.includes('..') || externalPath.includes('?') || externalPath.includes('#')) return null;
      let jobUrl: URL;
      try {
        jobUrl = new URL(externalPath, origin);
        if (jobUrl.origin !== origin || !jobUrl.pathname.startsWith('/job/')) return null;
      } catch { return null; }
      let info: Record<string, unknown> | null = null;
      const detailUrl = new URL('/wday/cxs/' + board.tenant + '/' + board.site + jobUrl.pathname, origin);
      try {
        const detail = record(await fetchJson(detailUrl));
        info = record(detail?.jobPostingInfo);
      } catch {}
      const title = stringValue(info?.title) ?? stringValue(posting.title);
      if (!title) return null;
      const bullets = Array.isArray(posting.bulletFields)
        ? posting.bulletFields.filter((item): item is string => typeof item === 'string').join(' ')
        : '';
      const type = stringValue(info?.timeType) ?? bullets;
      const locations = [
        workdayLocation(info?.location),
        ...(Array.isArray(info?.additionalLocations) ? info.additionalLocations.map(workdayLocation) : [])
      ].filter((item): item is string => Boolean(item));
      const locationText = [...new Set(locations)].join(' · ') || stringValue(posting.locationsText);
      const sourceJobId = stringValue(info?.jobReqId) ?? externalPath.split('/').at(-1) ?? jobUrl.pathname;
      const applyUrl = safeUrl(info?.externalUrl) ?? jobUrl.toString();
      const description = textValue(info?.jobDescription);
      const arrangement = workplaceFromText([stringValue(info?.workplaceType), description].filter(Boolean).join(' '));
      return {
        sourceJobId,
        title,
        employerName: stringValue(info?.companyName) ?? config.displayName,
        locationText,
        employmentType: employmentType(type),
        employmentRelationship: relationship(type),
        workArrangement: arrangement,
        descriptionText: description,
        postedAt: relativeWorkdayDate(posting.postedOn),
        sourceUrl: jobUrl.toString(),
        applyUrl
      } satisfies RemoteJob;
    }));
    jobs.push(...batch.filter((job): job is NonNullable<typeof job> => job !== null));
  }
  return jobs;
}

export async function fetchOracleHcm(config: SourceConfig, options: SourceSearchOptions): Promise<RemoteJob[]> {
  const board = oracleBoard(config.identifier);
  if (!board) throw new Error('Invalid Oracle HCM tenant host and career site identifier.');
  const url = new URL('https://' + board.host + '/hcmRestApi/resources/latest/recruitingCEJobRequisitions');
  url.searchParams.set('onlyData', 'true');
  url.searchParams.set('expand', 'requisitionList.secondaryLocations');
  const finder = ['siteNumber=' + board.site, 'limit=100', 'offset=0', 'sortBy=POSTING_DATES_DESC'];
  const query = phrase(options).replace(/[\"',;]/g, ' ').trim().slice(0, 80);
  const location = options.locationLabel.replace(/[\"',;]/g, ' ').trim().slice(0, 80);
  if (query) finder.splice(1, 0, 'keyword="' + query + '"');
  if (location) finder.splice(finder.length - 3, 0, 'location="' + location + '"');
  url.searchParams.set('finder', 'findReqs;' + finder.join(','));
  const payload = record(await fetchJson(url));
  const first = Array.isArray(payload?.items) ? record(payload.items[0]) : null;
  if (!Array.isArray(first?.requisitionList) || first.requisitionList.length > 100) {
    throw new Error('Oracle HCM response did not match the expected requisition-list format.');
  }
  return first.requisitionList.flatMap((value) => {
    const job = record(value);
    const id = job?.Id === undefined || job?.Id === null ? null : String(job.Id);
    const title = stringValue(job?.Title);
    if (!id || !/^[a-z0-9_-]{1,100}$/i.test(id) || !title) return [];
    const workplace = (stringValue(job?.WorkplaceType) ?? '').toUpperCase();
    const workArrangement = workplace.includes('REMOTE') ? 'remote'
      : workplace.includes('HYBRID') ? 'hybrid'
      : workplace.includes('ON_SITE') || workplace.includes('ONSITE') ? 'onsite' : null;
    const jobUrl = new URL('/hcmUI/CandidateExperience/en/sites/' + board.site + '/job/' + encodeURIComponent(id), 'https://' + board.host).toString();
    const description = textValue(job?.ShortDescriptionStr);
    const type = stringValue(job?.JobType) ?? stringValue(job?.EmploymentType);
    return [{
      sourceJobId: id,
      title,
      employerName: config.displayName,
      locationText: stringValue(job?.PrimaryLocation) ?? stringValue(job?.PrimaryLocationCountry),
      employmentType: employmentType(type),
      employmentRelationship: relationship(type),
      workArrangement,
      descriptionText: description,
      postedAt: publishedDate(job?.PostedDate),
      sourceUrl: jobUrl,
      applyUrl: jobUrl
    }];
  });
}
