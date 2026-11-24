const MAX_URLS = 8;

function decodeMimeHeader(value: string): string {
  return value.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_match, charset: string, encoding: string, payload: string) => {
    try {
      const bytes = encoding.toLowerCase() === 'b'
        ? Buffer.from(payload, 'base64')
        : Buffer.from(payload.replace(/_/g, ' ').replace(/=([a-f0-9]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))), 'binary');
      return new TextDecoder(charset, { fatal: false }).decode(bytes);
    } catch {
      return payload;
    }
  });
}

function decodeQuotedPrintable(value: string): string {
  const normalized = value.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let index = 0; index < normalized.length; index++) {
    if (normalized[index] === '=' && /^[a-f0-9]{2}$/i.test(normalized.slice(index + 1, index + 3))) {
      bytes.push(parseInt(normalized.slice(index + 1, index + 3), 16));
      index += 2;
    } else {
      const code = normalized.charCodeAt(index);
      if (code <= 0x7f) bytes.push(code);
      else bytes.push(...Buffer.from(normalized[index] ?? '', 'utf8'));
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
}

function decodeMimeBody(body: string, transferEncoding: string): string {
  const encoding = transferEncoding.trim().toLowerCase();
  if (encoding === 'base64') {
    try { return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8'); } catch { return ''; }
  }
  if (encoding === 'quoted-printable') return decodeQuotedPrintable(body);
  return body;
}

function parseMimeHeaders(raw: string): { headers: Map<string, string>; body: string } {
  const split = /\r?\n\r?\n/.exec(raw);
  const headerBlock = split ? raw.slice(0, split.index) : raw;
  const body = split ? raw.slice(split.index + split[0].length) : '';
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, ' ');
  const headers = new Map<string, string>();
  for (const line of unfolded.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator <= 0) continue;
    const name = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    headers.set(name, headers.has(name) ? headers.get(name) + ', ' + value : value);
  }
  return { headers, body };
}

function mimeParameter(header: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp('(?:^|;)\\s*' + escaped + '\\s*=\\s*(?:"([^"]*)"|([^;\\s]*))', 'i').exec(header);
  return match?.[1] ?? match?.[2] ?? null;
}

function collectMimeText(raw: string, output: { text: string[]; html: string[] }, depth = 0, counter = { parts: 0 }): void {
  if (depth > 5 || ++counter.parts > 40) return;
  const { headers, body } = parseMimeHeaders(raw);
  const disposition = headers.get('content-disposition') ?? '';
  if (/attachment/i.test(disposition)) return;
  const contentType = headers.get('content-type') ?? 'text/plain';
  const boundary = mimeParameter(contentType, 'boundary');
  if (/multipart\//i.test(contentType) && boundary && boundary.length <= 200) {
    const parts = body.split(new RegExp('(?:^|\\r?\\n)--' + boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:--)?[ \\t]*(?:\\r?\\n|$)'));
    for (const part of parts) {
      if (part.trim()) collectMimeText(part.replace(/^\r?\n/, ''), output, depth + 1, counter);
    }
    return;
  }
  const transferEncoding = headers.get('content-transfer-encoding') ?? '';
  const decoded = decodeMimeBody(body, transferEncoding);
  const charset = mimeParameter(contentType, 'charset') ?? 'utf-8';
  let content = decoded;
  try {
    if (transferEncoding.toLowerCase() === 'base64') {
      const bytes = Buffer.from(body.replace(/\s+/g, ''), 'base64');
      content = new TextDecoder(charset, { fatal: false }).decode(bytes);
    } else if (transferEncoding.toLowerCase() === 'quoted-printable') {
      const bytes = Buffer.from(decodeQuotedPrintable(body), 'utf8');
      content = new TextDecoder(charset, { fatal: false }).decode(bytes);
    }
  } catch { /* Keep the best-effort decoded body. */ }
  if (/^text\/html/i.test(contentType)) output.html.push(content);
  else if (/^text\/plain/i.test(contentType)) output.text.push(content);
}

export function parseRawEmailMessage(raw: string): {
  sender: string | null;
  subject: string;
  messageId: string | null;
  date: string | null;
  text: string;
  html: string;
} {
  if (!raw.trim() || raw.length > 2 * 1024 * 1024) throw new Error('Raw email is empty or exceeds the 2 MiB limit.');
  const { headers } = parseMimeHeaders(raw);
  const content = { text: [] as string[], html: [] as string[] };
  collectMimeText(raw, content);
  return {
    sender: decodeMimeHeader(headers.get('from') ?? ''),
    subject: decodeMimeHeader(headers.get('subject') ?? ''),
    messageId: decodeMimeHeader(headers.get('message-id') ?? '') || null,
    date: decodeMimeHeader(headers.get('date') ?? '') || null,
    text: content.text.join('\n\n').slice(0, 500000),
    html: content.html.join('\n').slice(0, 1000000)
  };
}

export function normalizeEmailSender(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 500) return null;
  const match = /(?:^|<)\s*([a-z0-9.!#$%&'*+/=?^`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,})\s*>?$/i.exec(value.trim());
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
