// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { getSearchPreferences } from './jobs.js';
import { recordBrowserDebug } from './browser-debug.js';
import type { BrowserPage, BrowserProvider } from './browser-driver.js';
import { fetchPinnedPublic } from './secure-public-fetch.js';

export interface GreenhouseSchemaField {
  name: string;
  label: string;
  type: string;
  required: boolean;
  options: string[];
}

export interface GreenhouseApplicationSchema {
  fields: GreenhouseSchemaField[];
  questionCount: number;
  locationQuestionCount: number;
  complianceQuestionCount: number;
  demographicQuestionCount: number;
}

export function parseGreenhouseJobBoardSchema(payload: unknown): GreenhouseApplicationSchema | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  const fields = new Map<string, GreenhouseSchemaField>();
  let questionCount = 0;
  let locationQuestionCount = 0;
  let complianceQuestionCount = 0;
  let demographicQuestionCount = 0;

  const addQuestions = (
    value: unknown,
    section: 'questions' | 'location' | 'compliance' | 'demographics'
  ): void => {
    const objectValue = value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
    const entries = Array.isArray(value)
      ? value
      : Array.isArray(objectValue?.questions)
        ? objectValue.questions
        : objectValue && Array.isArray(objectValue.fields)
          ? [objectValue]
          : [];
    for (const entry of entries.slice(0, 200)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const question = entry as Record<string, unknown>;
      const label = typeof question.label === 'string' ? question.label.trim().slice(0, 400) : '';
      const required = question.required === true;
      if (section === 'questions') questionCount += 1;
      else if (section === 'location') locationQuestionCount += 1;
      else if (section === 'compliance') complianceQuestionCount += 1;
      else demographicQuestionCount += 1;
      if (!Array.isArray(question.fields)) continue;
      for (const rawField of question.fields.slice(0, 20)) {
        if (!rawField || typeof rawField !== 'object' || Array.isArray(rawField)) continue;
        const field = rawField as Record<string, unknown>;
        const name = typeof field.name === 'string' && /^[a-zA-Z0-9_[\].-]{1,160}$/.test(field.name)
          ? field.name
          : '';
        if (!name) continue;
        const options = Array.isArray(field.values)
          ? field.values.flatMap((option) => {
              if (!option || typeof option !== 'object' || Array.isArray(option)) return [];
              const optionLabel = (option as Record<string, unknown>).label;
              return typeof optionLabel === 'string' && optionLabel.trim()
                ? [optionLabel.trim().slice(0, 200)]
                : [];
            }).slice(0, 100)
          : [];
        const existing = fields.get(name);
        if (existing) {
          existing.required ||= required;
          if (!existing.label && label) existing.label = label;
          for (const option of options) {
            if (!existing.options.includes(option) && existing.options.length < 100) existing.options.push(option);
          }
        } else {
          fields.set(name, {
            name,
            label,
            type: typeof field.type === 'string' ? field.type.slice(0, 80) : '',
            required,
            options: [...new Set(options)]
          });
        }
      }
    }
  };

  addQuestions(data.questions, 'questions');
  addQuestions(data.location_questions, 'location');
  addQuestions(data.compliance, 'compliance');
  addQuestions(data.compliance_questions, 'compliance');
  addQuestions(data.demographic_questions, 'demographics');
  return fields.size || questionCount || locationQuestionCount || complianceQuestionCount || demographicQuestionCount
    ? {
        fields: [...fields.values()],
        questionCount,
        locationQuestionCount,
        complianceQuestionCount,
        demographicQuestionCount
      }
    : null;
}

export function resolveGreenhouseBoardJobIdentifiers(value: string): { boardToken: string; jobId: string } | null {
  if (!value || value.length > 2048) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['job-boards.greenhouse.io', 'boards.greenhouse.io'].includes(url.hostname.toLowerCase())) return null;

  let boardToken = url.searchParams.get('for') ?? '';
  let jobId = url.searchParams.get('token') ?? '';
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length === 2 && segments[0] === 'embed' && segments[1] === 'job_app') {
    // Embedded applications identify the board/job with query parameters.
  } else if (segments.length === 3 && segments[1] === 'jobs') {
    boardToken = segments[0] ?? '';
    jobId = segments[2] ?? '';
  } else {
    return null;
  }
  if (!/^[a-z0-9_-]{1,80}$/i.test(boardToken) || !/^\d{1,16}$/.test(jobId)) return null;
  return { boardToken, jobId };
}

const GREENHOUSE_SCHEMA_CACHE = new Map<string, { expiresAt: number; schema: GreenhouseApplicationSchema | null }>();

export async function loadGreenhouseApplicationSchema(
  page: BrowserPage,
  provider: BrowserProvider
): Promise<GreenhouseApplicationSchema | null> {
  if (provider !== 'greenhouse') return null;
  let currentUrl: URL;
  try { currentUrl = new URL(await page.url()); } catch { return null; }
  const identifiers = resolveGreenhouseBoardJobIdentifiers(currentUrl.toString());
  if (!identifiers) return null;
  const { boardToken, jobId } = identifiers;

  const cacheKey = boardToken.toLowerCase() + '/' + jobId;
  const cached = GREENHOUSE_SCHEMA_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.schema;

  const requestUrl = 'https://boards-api.greenhouse.io/v1/boards/' +
    encodeURIComponent(boardToken) + '/jobs/' + encodeURIComponent(jobId) + '?questions=true';
  try {
    const response = await fetchPinnedPublic(requestUrl, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
      redirect: 'error'
    });
    if (!response.ok) {
      GREENHOUSE_SCHEMA_CACHE.set(cacheKey, { expiresAt: Date.now() + 30_000, schema: null });
      recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema request unavailable', {
        httpStatus: response.status
      }, 'warn');
      return null;
    }
    const maximumBytes = 1_000_000;
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
      recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema response exceeded size limit', {}, 'warn');
      return null;
    }
    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maximumBytes) {
          await reader.cancel().catch(() => undefined);
          recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema response exceeded size limit', {}, 'warn');
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
    const schema = parseGreenhouseJobBoardSchema(JSON.parse(body) as unknown);
    GREENHOUSE_SCHEMA_CACHE.set(cacheKey, { expiresAt: Date.now() + 5 * 60_000, schema });
    if (GREENHOUSE_SCHEMA_CACHE.size > 100) {
      const firstKey = GREENHOUSE_SCHEMA_CACHE.keys().next().value;
      if (firstKey) GREENHOUSE_SCHEMA_CACHE.delete(firstKey);
    }
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema shadow scan completed', {
      questionCount: schema?.questionCount ?? 0,
      locationQuestionCount: schema?.locationQuestionCount ?? 0,
      complianceQuestionCount: schema?.complianceQuestionCount ?? 0,
      demographicQuestionCount: schema?.demographicQuestionCount ?? 0,
      fieldCount: schema?.fields.length ?? 0,
      requiredFieldCount: schema?.fields.filter((field) => field.required).length ?? 0
    });
    return schema;
  } catch (error) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema request failed', {
      errorType: error instanceof Error ? error.name : 'unknown'
    }, 'warn');
    GREENHOUSE_SCHEMA_CACHE.set(cacheKey, { expiresAt: Date.now() + 30_000, schema: null });
    return null;
  }
}
