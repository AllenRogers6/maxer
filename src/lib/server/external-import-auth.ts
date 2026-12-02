// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { timingSafeEqual } from 'node:crypto';

export function hasValidBearerToken(header: string | null, expected: string | undefined): boolean {
  const configured = expected?.trim() ?? '';
  if (configured.length < 32 || !header?.startsWith('Bearer ')) return false;
  const supplied = header.slice(7).trim();
  if (!supplied || supplied.length !== configured.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(configured));
}

export async function readBoundedRequestText(request: Request, maxBytes: number): Promise<string> {
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > maxBytes) throw new Error('Request body is too large.');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new Error('Request body is too large.');
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
  return body + decoder.decode();
}
