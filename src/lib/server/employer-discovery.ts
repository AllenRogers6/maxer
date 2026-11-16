import { detectEmployerBoardFromUrl } from './source-discovery.js';
import type { SourceKind } from './sources.js';

export function isDiscoverySampleOnDomain(value: string, domain: string): boolean {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && (hostname === domain || hostname === 'www.' + domain);
  } catch {
    return false;
  }
}

export interface ResolvedEmployerDiscovery {
  kind: SourceKind | 'career_page';
  identifier: string;
  listingUrl: string;
  providerDetected: boolean;
}

export function resolveEmployerDiscovery(sampleUrl: string, domain: string): ResolvedEmployerDiscovery | null {
  if (!isDiscoverySampleOnDomain(sampleUrl, domain)) return null;
  const detected = detectEmployerBoardFromUrl(sampleUrl);
  return {
    kind: detected?.kind ?? 'career_page',
    identifier: detected?.identifier ?? sampleUrl,
    listingUrl: sampleUrl,
    providerDetected: Boolean(detected)
  };
}
