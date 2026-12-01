export interface BulkJobImportResult {
  url: string;
  imported: boolean;
  id?: string;
  error?: string;
}

export function buildBulkJobImportSummary(results: readonly BulkJobImportResult[]) {
  const imported = results.filter((item) => item.imported).length;
  return {
    body: {
      ok: imported > 0,
      imported,
      rejected: results.length - imported,
      results
    },
    status: imported > 0 ? 201 : 422
  };
}
