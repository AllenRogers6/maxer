import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearDiagnosticEvents, getDiagnosticSummary, listDiagnosticEvents, recordDiagnostic } from './diagnostics.js';
import { getDatabase } from './db/index.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-diagnostics-summary-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

beforeEach(() => {
  clearDiagnosticEvents();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('diagnostic summary filters', () => {
  it('returns totals, severity counts, subsystem counts, and latest time for the selected filters', () => {
    recordDiagnostic({ level: 'info', scope: 'database', event: 'database.connected' });
    recordDiagnostic({ level: 'error', scope: 'database', event: 'database.query.failed' });
    recordDiagnostic({ level: 'warn', scope: 'source', event: 'source.degraded' });

    const databaseSummary = getDiagnosticSummary({ scope: 'database' });
    expect(databaseSummary.total).toBe(2);
    expect(databaseSummary.byLevel).toMatchObject({ info: 1, error: 1, warn: 0, fatal: 0, debug: 0 });
    expect(databaseSummary.byScope).toEqual({ database: 2 });
    expect(databaseSummary.latestAt).toBeTruthy();

    const errorSummary = getDiagnosticSummary({ level: 'error' });
    expect(errorSummary.total).toBe(1);
    expect(errorSummary.byLevel.error).toBe(1);
    expect(errorSummary.byScope).toEqual({ database: 1 });

    const combinedSummary = getDiagnosticSummary({ level: 'warn', scope: 'source' });
    expect(combinedSummary.total).toBe(1);
    expect(combinedSummary.byScope).toEqual({ source: 1 });
  });

  it('recovers sanitized fallback events from a prior process and advances event IDs', () => {
    const originalDataDirectory = process.env.MAXER_DATA_DIR;
    const fallbackDirectory = mkdtempSync(join(testDirectory!, 'fallback-recovery-'));
    process.env.MAXER_DATA_DIR = fallbackDirectory;
    try {
      const fallbackPath = join(fallbackDirectory, 'diagnostics-fallback.ndjson');
      const fallbackEvent = (id: number, scope: string) => ({
        id,
        occurredAt: '2026-12-02T10:00:00.000Z',
        level: 'error',
        scope,
        event: scope + '.failed',
        message: 'Failure for applicant Alex Morgan',
        stack: null,
        details: { provider: 'test', candidateName: 'Alex Morgan' },
        traceId: null,
        requestId: null,
        durationMs: null
      });
      writeFileSync(fallbackPath, [
        JSON.stringify(fallbackEvent(1_000_000_450, 'source')),
        JSON.stringify(fallbackEvent(1_000_000_451, 'worker'))
      ].join('\n') + '\n', { mode: 0o600 });

      const recovered = listDiagnosticEvents({ limit: 10 });
      expect(recovered.map((event) => event.scope)).toEqual(['source', 'worker']);
      expect(recovered[0]?.message).not.toContain('Alex Morgan');
      expect(JSON.stringify(recovered)).not.toContain('Alex Morgan');

      const next = recordDiagnostic({ level: 'info', scope: 'system', event: 'system.recovered' });
      expect(next.id).toBeGreaterThan(1_000_000_451);
    } finally {
      if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
      else process.env.MAXER_DATA_DIR = originalDataDirectory;
      rmSync(fallbackDirectory, { recursive: true, force: true });
    }
  });

  it('removes scoped fallback events from durable NDJSON without deleting other scopes', () => {
    const fallbackPath = join(testDirectory!, 'diagnostics-fallback.ndjson');
    const event = (id: number, scope: string) => ({
      id,
      occurredAt: '2026-12-02T10:00:00.000Z',
      level: 'error',
      scope,
      event: scope + '.failed',
      message: 'Sanitized diagnostic message',
      stack: null,
      details: {},
      traceId: null,
      requestId: null,
      durationMs: null
    });
    writeFileSync(fallbackPath, [
      JSON.stringify(event(1_000_000_001, 'source')),
      JSON.stringify(event(1_000_000_002, 'worker'))
    ].join('\n') + '\n', { mode: 0o600 });

    clearDiagnosticEvents('source');

    const remaining = readFileSync(fallbackPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { scope: string });
    expect(remaining.map((item) => item.scope)).toEqual(['worker']);
  });

  it('returns an empty filtered summary when no events match', () => {
    recordDiagnostic({ level: 'info', scope: 'worker', event: 'worker.started' });
    expect(getDiagnosticSummary({ level: 'fatal', scope: 'database' })).toEqual({
      total: 0,
      byLevel: { debug: 0, info: 0, warn: 0, error: 0, fatal: 0 },
      byScope: {},
      latestAt: null
    });
  });
});
