const MAX_URLS = 8;

export function normalizeEmailSender(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 500) return null;
  const match = /(?:^|<)\s*([a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,})\s*>?$/i.exec(value.trim());
  return match?.[1]?.toLowerCase() ?? null;
}

export function isAllowedEmailSender(sender: string, allowlist: string): boolean {
  const allowed = allowlist.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(sender.toLowerCase());
}

export function extractJobAlertUrls(...content: unknown[]): string[] {
  const urls = new Set<string>();
  for (const value of content) {
    if (typeof value !== 'string') continue;
    const matches = value.match(/https?:\/\/[^\s<>"')]+/gi) ?? [];
    for (const candidate of matches) {
      const cleaned = candidate.replace(/&amp;/gi, '&').replace(/[.,;!?\]}]+$/g, '');
      try {
        const url = new URL(cleaned);
        if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443') continue;
        url.hash = '';
        urls.add(url.toString());
        if (urls.size >= MAX_URLS) return [...urls];
      } catch {
        continue;
      }
    }
  }
  return [...urls];
}
