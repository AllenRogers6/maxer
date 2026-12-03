// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { json } from '@sveltejs/kit';
import { parseFragment } from 'parse5';
import { z } from 'zod';
import { addManualJob, addSource } from '#lib/server/jobs.js';
import { getDatabase } from '#lib/server/db/index.js';
import { detectEmployerBoardFromUrl } from '#lib/server/source-discovery.js';
import type { RequestHandler } from './$types.js';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_IMPORT_REQUEST_BYTES = MAX_IMPORT_BYTES * 6 + 64 * 1024;
const MAX_IMPORT_ROWS = 500;
const MAX_IMPORT_COLUMNS = 64;
const inputSchema = z.object({
  format: z.enum(['csv', 'bookmarks']),
  content: z.string().min(1).max(MAX_IMPORT_BYTES + 1)
}).strict();

const jobSchema = z.object({
  title: z.string().trim().min(1).max(500),
  employerName: z.string().trim().min(1).max(200).default('Imported employer'),
  locationText: z.string().trim().max(250).default(''),
  url: z.string().trim().url().max(2048),
  descriptionText: z.string().trim().max(20000).optional()
}).strict();

type ImportJob = z.infer<typeof jobSchema>;
type HtmlNode = {
  tagName?: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: HtmlNode[];
  value?: string;
};

function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;
  const input = content.replace(/^\uFEFF/, '');
  const pushField = () => {
    if (row.length >= MAX_IMPORT_COLUMNS) throw new Error('A CSV import can contain at most 64 columns.');
    row.push(field);
  };
  const finishRow = () => {
    pushField();
    field = '';
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
    closedQuote = false;
  };

  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (char === undefined) continue;
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += char;
      }
    } else if (closedQuote) {
      if (char === ',') {
        pushField();
        field = '';
        closedQuote = false;
      } else if (char === '\n' || char === '\r') {
        if (char === '\r' && input[index + 1] === '\n') index++;
        finishRow();
        if (rows.length > MAX_IMPORT_ROWS + 1) break;
      } else if (char !== ' ' && char !== '\t') {
        throw new Error('CSV contains unexpected characters after a closing quote.');
      }
    } else if (char === '"') {
      if (field.length > 0) throw new Error('CSV contains a quote inside an unquoted field.');
      quoted = true;
    } else if (char === ',') {
      pushField();
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[index + 1] === '\n') index++;
      finishRow();
      if (rows.length > MAX_IMPORT_ROWS + 1) break;
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('CSV contains an unterminated quoted field.');
  pushField();
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function csvJobs(content: string): Array<{ row: number; value: unknown }> {
  const rows = parseCsv(content);
  if (rows.length < 2) throw new Error('CSV must contain a header and at least one job row.');
  if (rows.length > MAX_IMPORT_ROWS + 1) throw new Error('A bulk import can contain at most 500 jobs.');
  const headerRow = rows[0];
  if (!headerRow) throw new Error('CSV header row is missing.');
  const headers = headerRow.map((value) => value.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const column = (...names: string[]) => headers.findIndex((header) => names.includes(header));
  const titleIndex = column('title', 'jobtitle', 'position');
  const urlIndex = column('url', 'joburl', 'applyurl', 'link', 'applicationurl');
  if (titleIndex < 0 || urlIndex < 0) throw new Error('CSV headers must include title and url columns.');
  const employerIndex = column('company', 'employer', 'employername', 'organization');
  const locationIndex = column('location', 'locationtext', 'city');
  const descriptionIndex = column('description', 'descriptiontext', 'summary');
  return rows.slice(1).map((values, index) => ({
    row: index + 2,
    value: {
      title: values[titleIndex] ?? '',
      employerName: employerIndex < 0 ? 'Imported employer' : values[employerIndex] ?? '',
      locationText: locationIndex < 0 ? '' : values[locationIndex] ?? '',
      url: values[urlIndex] ?? '',
      ...(descriptionIndex < 0 ? {} : { descriptionText: values[descriptionIndex] ?? '' })
    }
  }));
}

function nodeText(node: HtmlNode): string {
  return (node.value ?? '') + (node.childNodes ?? []).map(nodeText).join('');
}

function bookmarkJobs(content: string): Array<{ row: number; value: unknown }> {
  const fragment = parseFragment(content) as unknown as HtmlNode;
  const results: Array<{ row: number; value: unknown }> = [];
  const visit = (node: HtmlNode): void => {
    if (node.tagName === 'a') {
      const href = node.attrs?.find((attribute) => attribute.name.toLowerCase() === 'href')?.value ?? '';
      const title = nodeText(node).replace(/\s+/g, ' ').trim();
      if (href && title) {
        let employerName = 'Imported employer';
        try { employerName = new URL(href).hostname.replace(/^www\./i, ''); } catch { /* Validation reports invalid links below. */ }
        results.push({
          row: results.length + 1,
          value: { title, employerName, url: href, locationText: '' }
        });
      }
    }
    for (const child of node.childNodes ?? []) visit(child);
  };
  visit(fragment);
  if (results.length === 0) throw new Error('No job links were found in this bookmarks export.');
  if (results.length > MAX_IMPORT_ROWS) throw new Error('A bulk import can contain at most 500 bookmarks.');
  return results;
}

function saveDiscoveredBoard(job: ImportJob): void {
  const detected = detectEmployerBoardFromUrl(job.url);
  if (!detected) return;
  const exists = getDatabase().sqlite.prepare(
    'SELECT id FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)'
  ).get(detected.kind, detected.identifier);
  if (exists) return;
  try {
    addSource({ kind: detected.kind, displayName: job.employerName, identifier: detected.identifier, enabled: false });
  } catch {
    // Keep the user-imported posting even when optional board discovery fails.
  }
}

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const declaredLength = request.headers.get('content-length');
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > MAX_IMPORT_REQUEST_BYTES) {
    return json({ error: 'Import request is too large. Import files must be 2 MiB or smaller.' }, { status: 413 });
  }
  const reader = request.body?.getReader();
  if (!reader) return json({ error: 'Invalid request body.' }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let requestBytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      requestBytes += chunk.value.byteLength;
      if (requestBytes > MAX_IMPORT_REQUEST_BYTES) {
        await reader.cancel();
        return json({ error: 'Import request is too large. Import files must be 2 MiB or smaller.' }, { status: 413 });
      }
      chunks.push(chunk.value);
    }
  } catch {
    return json({ error: 'Could not read the import request.' }, { status: 400 });
  }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; }
  catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a CSV or browser bookmarks export.' }, { status: 400 });
  if (Buffer.byteLength(parsed.data.content, 'utf8') > MAX_IMPORT_BYTES) {
    return json({ error: 'Import file exceeds the 2 MiB limit.' }, { status: 413 });
  }

  let candidates: Array<{ row: number; value: unknown }>;
  try {
    candidates = parsed.data.format === 'csv'
      ? csvJobs(parsed.data.content)
      : bookmarkJobs(parsed.data.content);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to read this import.' }, { status: 400 });
  }

  let imported = 0;
  let rejected = 0;
  const issues: Array<{ row: number; error: string }> = [];
  for (const candidate of candidates) {
    const job = jobSchema.safeParse(candidate.value);
    if (!job.success) {
      rejected++;
      issues.push({ row: candidate.row, error: 'Missing a valid title or HTTPS job URL.' });
      continue;
    }
    try {
      const saved = addManualJob(job.data);
      saveDiscoveredBoard(job.data);
      if (saved.id) imported++;
    } catch (error) {
      rejected++;
      issues.push({
        row: candidate.row,
        error: error instanceof Error ? error.message.slice(0, 180) : 'Unable to save this job.'
      });
    }
  }

  return json({ ok: true, imported, rejected, issues: issues.slice(0, 100) }, { status: imported > 0 ? 201 : 422 });
};
