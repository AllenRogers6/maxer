import type { SourceKind } from './sources.js';

export interface DetectedEmployerBoard {
  kind: SourceKind;
  identifier: string;
}

function pathSegments(pathname: string): string[] {
  try {
    return pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  } catch {
    return [];
  }
}

function validSlug(value: string | undefined): value is string {
  return Boolean(value && /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value));
}

export function detectEmployerBoardFromUrl(value: string | null | undefined): DetectedEmployerBoard | null {
  if (!value || value.length > 2048) return null;
  const rawPath = /^https:\/\/[^/?#]+([^?#]*)/i.exec(value)?.[1] ?? '';
  if (/(?:^|\/)(?:\.{1,2}|%2e(?:%2e)?)(?:\/|$)/i.test(rawPath) || /%(?:2f|5c)/i.test(rawPath)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname.length > 253) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const parts = pathSegments(url.pathname);
  let identifier: string | null = null;
  let kind: SourceKind | null = null;

  if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
    kind = 'greenhouse';
    identifier = parts[0] === 'embed' ? parts[1] ?? null : parts[0] ?? null;
  } else if (host === 'boards-api.greenhouse.io' && parts[0] === 'v1' && parts[1] === 'boards') {
    kind = 'greenhouse';
    identifier = parts[2] ?? null;
  } else if (host === 'jobs.lever.co') {
    kind = 'lever';
    identifier = parts[0] ?? null;
  } else if (host === 'jobs.ashbyhq.com') {
    kind = 'ashby';
    identifier = parts[0] ?? null;
  } else if (host === 'apply.workable.com') {
    kind = 'workable';
    identifier = parts[0] ?? null;
  } else if (host === 'jobs.smartrecruiters.com') {
    kind = 'smartrecruiters';
    identifier = parts[0] ?? null;
  } else if (host.endsWith('.recruitee.com') && host.split('.').length === 3) {
    kind = 'recruitee';
    identifier = host.slice(0, -'.recruitee.com'.length);
  } else if (host.endsWith('.breezy.hr') && host.split('.').length === 3) {
    kind = 'breezy';
    identifier = host.slice(0, -'.breezy.hr'.length);
  } else if (host.endsWith('.teamtailor.com') && host.split('.').length === 3) {
    kind = 'teamtailor';
    identifier = host.slice(0, -'.teamtailor.com'.length);
  } else if (host.endsWith('.jobs.personio.de') && host.split('.').length === 4) {
    kind = 'personio';
    identifier = host.slice(0, -'.jobs.personio.de'.length);
  } else if (host.endsWith('.bamboohr.com') && parts[0] === 'careers') {
    kind = 'bamboohr'; identifier = url.origin + '/careers/list';
  } else if (host.endsWith('.applytojob.com') && parts[0] === 'apply') {
    kind = 'jazzhr'; identifier = url.origin + '/apply';
  } else if (host === 'ats.rippling.com' && parts.length >= 1) {
    kind = 'rippling'; identifier = url.origin + '/' + parts[0] + '/jobs';
  } else if (host === 'recruiting.paylocity.com' && parts[0] === 'recruiting' && parts[1] === 'jobs' && parts[2] === 'All' && parts[3]) {
    kind = 'paylocity'; identifier = url.origin + '/recruiting/jobs/All/' + parts[3];
  } else if ((host.endsWith('.ultipro.com') || host.endsWith('.ultipro.ca')) && parts.length >= 1) {
    kind = 'ukg'; identifier = url.origin + '/' + parts.slice(0, Math.min(parts.length, 4)).map(encodeURIComponent).join('/');
  } else if (host.endsWith('.oraclecloud.com') && parts.includes('CandidateExperience')) {
    kind = 'oracle_recruiting';
    const siteIndex = parts.indexOf('sites');
    if (siteIndex >= 0 && parts[siteIndex + 1]) identifier = url.origin + '/' + parts.slice(0, siteIndex + 2).map(encodeURIComponent).join('/') + '/requisitions';
  } else if (/(?:^|\.)successfactors\.(?:com|eu|uk|de|cn)$/i.test(host) || host.endsWith('.jobs2web.com') || host.endsWith('.jobs.hr.cloud.sap')) {
    kind = 'successfactors'; identifier = url.toString();
  } else if (host.endsWith('.icims.com') && parts[0] === 'jobs') {
    kind = 'icims'; identifier = url.origin + '/jobs/search';
  } else if ((host === 'governmentjobs.com' || host === 'www.governmentjobs.com') && parts[0] === 'careers' && parts[1]) {
    kind = 'neogov'; identifier = url.origin + '/careers/' + encodeURIComponent(parts[1]);
  } else {
    const workday = /^([a-z0-9-]+\.wd\d+)\.myworkdayjobs\.com$/i.exec(host);
    if (workday) {
      kind = 'workday';
      const site = /^[a-z]{2}-[a-z]{2}$/i.test(parts[0] ?? '') ? parts[1] : parts[0];
      const workdayHost = workday[1];
      if (validSlug(site) && workdayHost) identifier = workdayHost.toLowerCase() + '.myworkdayjobs.com/' + site.toLowerCase();
    }
  }

  if (!kind) return null;
  if (["bamboohr","jazzhr","rippling","paylocity","ukg","oracle_recruiting","successfactors","icims","neogov"].includes(kind)) {
    if (!identifier) return null;
    try { const board = new URL(identifier); if (board.protocol !== 'https:' || board.username || board.password || board.port) return null; }
    catch { return null; }
    return { kind, identifier };
  }
  if (!validSlug(identifier ?? undefined)) {
    if (kind !== 'workday' || !identifier) return null;
  }
  return identifier ? { kind, identifier } : null;
}

export function detectEmployerBoardsFromHtml(html: string, pageUrl: string): Array<DetectedEmployerBoard & { occurrences: number }> {
  if (!html || html.length > 3 * 1024 * 1024) return [];
  let base: URL;
  try {
    base = new URL(pageUrl);
    if (base.protocol !== 'https:' || base.username || base.password || base.port) return [];
  } catch {
    return [];
  }
  const found = new Map<string, DetectedEmployerBoard & { occurrences: number }>();
  const links = /<(a|iframe)\b([^>]*)>/gi;
  for (const match of html.matchAll(links)) {
    const attribute = (match[1] ?? '').toLowerCase() === 'iframe' ? 'src' : 'href';
    const href = attribute === 'src'
      ? /\bsrc\s*=\s*(["'])(.*?)\1/i.exec(match[2] ?? '')?.[2]
      : /\bhref\s*=\s*(["'])(.*?)\1/i.exec(match[2] ?? '')?.[2];
    if (!href) continue;
    try {
      const candidate = new URL(href.replace(/&amp;/gi, '&'), base);
      if (candidate.protocol !== 'https:' || candidate.username || candidate.password || candidate.port) continue;
      const detected = detectEmployerBoardFromUrl(candidate.toString());
      if (!detected) continue;
      const key = detected.kind + ':' + detected.identifier;
      const existing = found.get(key);
      if (existing) existing.occurrences++;
      else found.set(key, { ...detected, occurrences: 1 });
    } catch {
      continue;
    }
  }
  return [...found.values()].toSorted((left, right) => right.occurrences - left.occurrences || left.kind.localeCompare(right.kind));
}
