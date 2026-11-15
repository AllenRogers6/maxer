import type { RemoteJob, SourceConfig, SourceFetchDiagnostics } from './sources.js';
import { normalizeJobDescription } from '#lib/job-content.js';
import { fetchApprovedSourceText } from './public-pages.js';

function decodeXmlText(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_match, digits: string) => {
      const code = Number(digits);
      return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([\da-f]+);/gi, (_match, digits: string) => {
      const code = Number.parseInt(digits, 16);
      return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }).trim();
}

function xmlValue(xml: string, tag: string): string | null {
  const name = tag.replace(/[^a-z0-9_-]/gi, '');
  const match = new RegExp('<(?:[\\w.-]+:)?' + name + '\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?' + name + '\\s*>', 'i').exec(xml);
  return match ? decodeXmlText(match[1] ?? '') : null;
}

function safeJazzHrUrl(value: string | null, expectedHost: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' && url.hostname.toLowerCase() === expectedHost.toLowerCase()) url.protocol = 'https:';
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseJazzHrXmlFeed(config: SourceConfig, xml: string, companySlug: string, diagnostics?: SourceFetchDiagnostics): RemoteJob[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('JazzHR feeds with entity declarations are not supported.');
  const rows = [...xml.matchAll(/<job\b[^>]*>([\s\S]*?)<\/job\s*>/gi)].slice(0, 5000);
  if (diagnostics) diagnostics.recordsSeen += rows.length;
  const result: RemoteJob[] = [];
  const seen = new Set<string>();
  const jobHost = companySlug + '.applytojob.com';
  for (let index = 0; index < rows.length; index++) {
    const body = rows[index]?.[1] ?? '';
    const id = xmlValue(body, 'id') ?? xmlValue(body, 'internalcode') ?? String(index);
    const title = xmlValue(body, 'title');
    if (!id || !title) {
      if (diagnostics) diagnostics.recordsRejected++;
      continue;
    }
    if (seen.has(id)) {
      if (diagnostics) diagnostics.recordsDeduplicated++;
      continue;
    }
    seen.add(id);
    const city = xmlValue(body, 'city');
    const state = xmlValue(body, 'state');
    const country = xmlValue(body, 'country');
    const location = [city, state, country].filter(Boolean).join(', ');
    const link = safeJazzHrUrl(xmlValue(body, 'url'), jobHost);
    const type = xmlValue(body, 'type') ?? '';
    result.push({
      sourceJobId: id,
      title: title.slice(0, 500),
      employerName: config.displayName,
      locationText: location || null,
      employmentType: /full/i.test(type) ? 'fulltime'
        : /part/i.test(type) ? 'parttime'
          : /contract/i.test(type) ? 'contract'
            : /intern/i.test(type) ? 'internship' : null,
      employmentRelationship: /contract/i.test(type) ? 'contract' : null,
      workArrangement: /remote/i.test(location) ? 'remote' : /hybrid/i.test(location) ? 'hybrid' : null,
      descriptionText: normalizeJobDescription(xmlValue(body, 'description')),
      postedAt: null,
      sourceUrl: link,
      applyUrl: link
    });
  }
  return result;
}

export async function fetchJazzHrJobs(config: SourceConfig, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  if (!board.hostname.endsWith('.applytojob.com')) throw new Error('JazzHR source must use an applytojob.com employer career host.');
  const slug = board.hostname.slice(0, -'.applytojob.com'.length);
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/i.test(slug)) throw new Error('JazzHR company slug is invalid.');
  const endpoint = 'https://app.jazz.co/feeds/export/jobs/' + encodeURIComponent(slug);
  const feed = await fetchApprovedSourceText(config, endpoint, 'app.jazz.co');
  return parseJazzHrXmlFeed(config, feed.body, slug, diagnostics);
}

export function parseNeogovRssFeed(config: SourceConfig, xml: string, diagnostics?: SourceFetchDiagnostics): RemoteJob[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('NEOGOV feeds with entity declarations are not supported.');
  const items = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi)].slice(0, 5000);
  if (diagnostics) diagnostics.recordsSeen += items.length;
  return items.flatMap((item, index) => {
    const body = item[1] ?? '';
    const title = xmlValue(body, 'title');
    const link = xmlValue(body, 'link');
    const id = xmlValue(body, 'guid') ?? link ?? String(index);
    if (!title || !id) {
      if (diagnostics) diagnostics.recordsRejected++;
      return [];
    }
    const location = xmlValue(body, 'category') ?? xmlValue(body, 'location');
    let safeUrl: string | null = null;
    if (link) {
      try {
        const url = new URL(link);
        if (url.protocol === 'https:' && ['governmentjobs.com', 'www.governmentjobs.com'].includes(url.hostname.toLowerCase()) && !url.username && !url.password) safeUrl = url.toString();
      } catch { /* A malformed feed link remains null. */ }
    }
    return [{
      sourceJobId: id,
      title: title.slice(0, 500),
      employerName: config.displayName,
      locationText: location,
      employmentType: null,
      employmentRelationship: null,
      workArrangement: /remote/i.test(location ?? '') ? 'remote' : null,
      descriptionText: normalizeJobDescription(xmlValue(body, 'description')),
      postedAt: xmlValue(body, 'pubDate'),
      sourceUrl: safeUrl,
      applyUrl: safeUrl
    }];
  });
}

export async function fetchNeogovJobs(config: SourceConfig, diagnostics?: SourceFetchDiagnostics): Promise<RemoteJob[]> {
  const board = new URL(config.identifier);
  const parts = board.pathname.split('/').filter(Boolean);
  const index = parts.findIndex((part) => part.toLowerCase() === 'careers');
  const agency = index >= 0 ? parts[index + 1] : null;
  if (!agency || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(agency)) throw new Error('NEOGOV GovernmentJobs URL must include its agency slug.');
  const feed = new URL('/SearchEngine/JobsFeed', board.origin);
  feed.searchParams.set('agency', agency);
  const response = await fetchApprovedSourceText(config, feed.toString(), board.hostname);
  return parseNeogovRssFeed(config, response.body, diagnostics);
}
