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
  } else {
    const workday = /^([a-z0-9-]+\.wd\d+)\.myworkdayjobs\.com$/i.exec(host);
    if (workday) {
      kind = 'workday';
      const site = /^[a-z]{2}-[a-z]{2}$/i.test(parts[0] ?? '') ? parts[1] : parts[0];
      if (validSlug(site)) identifier = workday[1]!.toLowerCase() + '.myworkdayjobs.com/' + site.toLowerCase();
    }
  }

  if (!kind || !validSlug(identifier ?? undefined)) {
    if (kind !== 'workday' || !identifier) return null;
  }
  return identifier ? { kind, identifier } : null;
}
