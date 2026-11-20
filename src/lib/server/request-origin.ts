const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isAllowedLocalMutationOrigin(
  origin: string | null,
  protocol: string,
  host: string
): boolean {
  if (!origin || !host || !['http:', 'https:'].includes(protocol)) return false;

  let originUrl: URL;
  let hostUrl: URL;
  try {
    originUrl = new URL(origin);
    hostUrl = new URL(protocol + '//' + host);
  } catch {
    return false;
  }

  if (originUrl.origin !== origin) return false;
  if (!LOCAL_HOSTS.has(originUrl.hostname.toLowerCase())) return false;
  if (!LOCAL_HOSTS.has(hostUrl.hostname.toLowerCase())) return false;

  return originUrl.protocol === hostUrl.protocol && originUrl.port === hostUrl.port;
}

export function isAllowedBrowserExtensionOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return url.origin === origin && url.protocol === 'chrome-extension:' &&
      /^[a-p]{32}$/.test(url.hostname);
  } catch {
    return false;
  }
}
