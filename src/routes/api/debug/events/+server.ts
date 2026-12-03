import { json } from '@sveltejs/kit';
import { clearDiagnosticEvents, getDiagnosticSummary, listDiagnosticEvents, type DiagnosticLevel } from '#lib/server/diagnostics.js';
import type { RequestHandler } from './$types.js';

const levels = new Set<DiagnosticLevel>(['debug', 'info', 'warn', 'error', 'fatal']);
const scopes = new Set(['server','http','browser','auto-apply','browser-worker','worker','scheduler','database','security','client','system','application','local-ai','plugins']);

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const level = url.searchParams.get('level') ?? '';
  const scope = url.searchParams.get('scope') ?? '';
  if (level && !levels.has(level as DiagnosticLevel)) return json({ error: 'Invalid level filter.' }, { status: 400 });
  if (scope && !scopes.has(scope)) return json({ error: 'Invalid scope filter.' }, { status: 400 });
  const after = Math.max(0, Number(url.searchParams.get('after') ?? 0) || 0);
  const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') ?? 200) || 200));
  return json({
    events: listDiagnosticEvents({ after, limit, ...(level ? { level: level as DiagnosticLevel } : {}), ...(scope ? { scope } : {}) }),
    summary: getDiagnosticSummary({
      ...(level ? { level: level as DiagnosticLevel } : {}),
      ...(scope ? { scope } : {})
    })
  }, { headers: { 'cache-control': 'no-store' } });
};

export const DELETE: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const scope = url.searchParams.get('scope') ?? '';
  if (scope && !scopes.has(scope)) return json({ error: 'Invalid scope filter.' }, { status: 400 });
  clearDiagnosticEvents(scope || undefined);
  return json({ ok: true });
};
