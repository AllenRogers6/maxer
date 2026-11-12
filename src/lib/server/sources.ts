import { z } from 'zod';
import { parseHourlyPayRange, type HourlyPayRange } from './pay.js';

export type SourceKind = 'greenhouse' | 'lever' | 'jobicy' | 'remoteok' | 'adzuna' | 'usajobs' | 'public_page';

export interface SourceConfig {
  id: string;
  kind: SourceKind;
  displayName: string;
  identifier: string;
  enabled: boolean;
}

export interface RemoteJob {
  sourceJobId: string;
  title: string;
  employerName: string;
  locationText: string | null;
  employmentType: string | null;
  employmentRelationship: string | null;
  workArrangement: string | null;
  descriptionText: string | null;
  postedAt: string | null;
  sourceUrl: string | null;
  applyUrl: string | null;
  hourlyPayRange?: HourlyPayRange | null;
}

const optionalGreenhouseText = z.string().nullable().optional();

const greenhouseJob = z.object({
  id: z.union([z.string().min(1), z.number().int().nonnegative()]),
  title: z.string().min(1).max(500),
  absolute_url: optionalGreenhouseText,
  updated_at: optionalGreenhouseText,
  content: optionalGreenhouseText,
  location: z.unknown().optional(),
  metadata: z.unknown().optional()
}).passthrough();

const leverJob = z.object({
  id: z.string().min(1),
  text: z.string().min(1).max(250),
  hostedUrl: z.string().optional(),
  applyUrl: z.string().optional(),
  descriptionPlain: z.string().optional(),
  description: z.string().optional(),
  createdAt: z.number().optional(),
  workplaceType: z.string().optional(),
  categories: z.object({
    location: z.string().optional(),
    commitment: z.string().optional(),
    team: z.string().optional()
  }).passthrough().optional()
}).passthrough();

function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(value: string): string {
  return value.replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\\d+);/g, (_, digits: string) => {
      const code = Number(digits);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([\\da-f]+);/gi, (_, digits: string) => {
      const code = Number.parseInt(digits, 16);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
    });
}


function plainText(value: string | null | undefined): string | null {
  if (!value) return null;
  const decoded = decodeHtmlEntities(value.replace(/\\(?=<\\/?[a-z!/])/gi, ''));
  const text = decoded.replace(/<!--[\\s\\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)\\b[^>]*>[\\s\\S]*?<\\/\\1>/gi, ' ')
    .replace(/<br\\s*\\/?\\s*>/gi, '\\n')
    .replace(/<li\\b[^>]*>/gi, '\\n• ')
    .replace(/<\\/li\\s*>/gi, '\\n')
    .replace(/<h[1-6]\\b[^>]*>/gi, '\\n\\n')
    .replace(/<\\/(?:p|div|section|article|h[1-6]|tr|ul|ol|table)\\s*>/gi, '\\n\\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\\[([^\\]]+)\\]\\((?:https?:\\/\\/)[^)]+\\)/g, '$1')
    .replace(/[ \\t]+/g, ' ').replace(/ *\\n */g, '\\n').replace(/\\n{3,}/g, '\\n\\n')
    .trim();
  return text || null;
}

function normalizeEmploymentType(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.toLowerCase();
  if (normalized.includes('full')) return 'fulltime';
  if (normalized.includes('part')) return 'parttime';
  if (normalized.includes('intern')) return 'internship';
  if (normalized.includes('contract')) return 'contract';
  if (normalized.includes('temporary') || normalized.includes('seasonal')) return 'temporary';
  return null;
}

function normalizeRelationship(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.toLowerCase();
  if (normalized.includes('contract')) return 'contract';
  if (normalized.includes('temporary') || normalized.includes('seasonal')) return 'temporary';
  if (normalized.includes('permanent') || normalized.includes('regular')) return 'permanent';
  return null;
}

function normalizeWorkArrangement(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (normalized.includes('remote')) return 'remote';
  if (normalized.includes('hybrid')) return 'hybrid';
  if (normalized.includes('on site') || normalized.includes('onsite') || normalized.includes('office')) return 'onsite';
  return null;
}

async function readBoundedBody(response: Response, limit = 5 * 1024 * 1024): Promise<string> {
  if (!response.body) throw new Error('Source returned an empty response.');
  if (Number(response.headers.get('content-length') ?? 0) > limit) throw new Error('Source response exceeded the size limit.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let result = '';
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Source response exceeded the size limit.');
    }
    result += decoder.decode(part.value, { stream: true });
  }
  return result + decoder.decode();
}

async function requestJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'Maxer/0.1 (local job search)' },
    signal: AbortSignal.timeout(15000),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('Source returned HTTP ' + response.status + '.');
  try { return JSON.parse(await readBoundedBody(response)) as unknown; }
  catch (error) {
    if (error instanceof SyntaxError) throw new Error('Source returned invalid JSON.');
    throw error;
  }
}

function greenhouseLocation(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const name = (value as Record<string, unknown>).name;
  return typeof name === 'string' ? name.trim() || null : null;
}

function greenhouseMetadata(value: unknown): Array<{ name: string; value: unknown }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    return [{ name: typeof record.name === 'string' ? record.name : '', value: record.value }];
  });
}

export async function fetchGreenhouse(config: SourceConfig): Promise<RemoteJob[]> {
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(config.identifier)) throw new Error('Invalid Greenhouse board identifier.');
  const endpoint = 'https://boards-api.greenhouse.io/v1/boards/' + encodeURIComponent(config.identifier) + '/jobs';
  let response: unknown;
  try {
    response = await requestJson(endpoint + '?content=true');
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'Source response exceeded the size limit.') throw error;
    response = await requestJson(endpoint);
  }
  const board = z.object({ jobs: z.array(z.unknown()).max(5000) }).safeParse(response);
  if (!board.success) throw new Error('Greenhouse response did not match the expected format.');
  const jobs = board.data.jobs.flatMap((item) => {
    const parsed = greenhouseJob.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  if (board.data.jobs.length > 0 && jobs.length === 0) {
    throw new Error('Greenhouse response contained no valid job records.');
  }
  return jobs.map((job) => {
    const metadata = greenhouseMetadata(job.metadata);
    const jobType = metadata.find((item) => item.name.toLowerCase().includes('employment'));
    const arrangement = metadata.find((item) => /workplace|work arrangement|location type/i.test(item.name));
    const hourlyPayRange = metadata
      .filter((item) => /pay|salary|compensation/i.test(item.name))
      .map((item) => parseHourlyPayRange(typeof item.value === 'string' || typeof item.value === 'number' ? String(item.value) : ''))
      .find((range): range is HourlyPayRange => range !== null) ?? null;
    const locationText = greenhouseLocation(job.location);
    return {
      sourceJobId: String(job.id), title: job.title, employerName: config.displayName,
      locationText, employmentType: normalizeEmploymentType(typeof jobType?.value === 'string' ? jobType.value : null),
      employmentRelationship: normalizeRelationship(typeof jobType?.value === 'string' ? jobType.value : null),
      workArrangement: normalizeWorkArrangement(typeof arrangement?.value === 'string' ? arrangement.value : null)
        ?? normalizeWorkArrangement(locationText),
      hourlyPayRange, descriptionText: plainText(job.content), postedAt: job.updated_at ?? null,
      sourceUrl: safeExternalUrl(job.absolute_url), applyUrl: safeExternalUrl(job.absolute_url)
    };
  });
}

export async function fetchLever(config: SourceConfig): Promise<RemoteJob[]> {
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(config.identifier)) throw new Error('Invalid Lever site identifier.');
  const response = await requestJson('https://api.lever.co/v0/postings/' + encodeURIComponent(config.identifier) + '?mode=json');
  const payload = z.array(leverJob).max(2000).safeParse(response);
  if (!payload.success) throw new Error('Lever response did not match the expected format.');
  return payload.data.map((job) => ({
    sourceJobId: job.id, title: job.text, employerName: config.displayName,
    locationText: job.categories?.location ?? null, employmentType: normalizeEmploymentType(job.categories?.commitment),
    employmentRelationship: normalizeRelationship(job.categories?.commitment),
    workArrangement: normalizeWorkArrangement(job.workplaceType),
    descriptionText: plainText(job.descriptionPlain ?? job.description),
    postedAt: typeof job.createdAt === 'number' ? new Date(job.createdAt).toISOString() : null,
    sourceUrl: safeExternalUrl(job.hostedUrl), applyUrl: safeExternalUrl(job.applyUrl)
  }));
}

export interface SourceSearchOptions {
  searchQuery: string;
  targetTitles: string[];
  locationLabel: string;
}

export function isSafeJobUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}
