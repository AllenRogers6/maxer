import { describe, expect, it } from 'vitest';
import { buildBulkJobImportSummary } from './bulk-job-import-summary.js';

describe('bulk job import summary', () => {
  it('returns a created response when at least one item imports', () => {
    const results = [
      { url: 'https://jobs.example/1', imported: true, id: 'job-1' },
      { url: 'https://jobs.example/2', imported: false, error: 'Rejected' }
    ];
    const summary = buildBulkJobImportSummary(results);
    expect(summary.status).toBe(201);
    expect(summary.body).toEqual({ ok: true, imported: 1, rejected: 1, results });
    expect(summary.body.results).toBe(results);
  });

  it('returns unprocessable when no item imports', () => {
    const summary = buildBulkJobImportSummary([
      { url: 'https://jobs.example/1', imported: false, error: 'Rejected' }
    ]);
    expect(summary.status).toBe(422);
    expect(summary.body.ok).toBe(false);
    expect(summary.body.imported).toBe(0);
    expect(summary.body.rejected).toBe(1);
  });
});
