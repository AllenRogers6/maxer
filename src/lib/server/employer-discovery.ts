export function isDiscoverySampleOnDomain(value: string, domain: string): boolean {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/\\.$/, '');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && (hostname === domain || hostname === 'www.' + domain);
  } catch {
    return false;
  }
}
