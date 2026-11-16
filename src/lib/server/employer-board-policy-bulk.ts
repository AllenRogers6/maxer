import { getDatabase } from './db/index.js';
import { getSourceAccessPolicy, saveSourceAccessPolicy } from './source-access.js';
import { getSourceAdapter } from './source-adapters.js';
import type { SourcePermissionBasis } from './source-adapter.js';

export interface BulkSourceApproval {
  sourceId: string;
  evidenceUrl: string;
  termsUrl?: string | null;
  permissionBasis: SourcePermissionBasis;
  reviewNotes?: string | null;
  approvalDays?: number;
  requestsPerMinute?: number;
  maxPages?: number;
}

export function approveSourcePoliciesInBulk(entries: BulkSourceApproval[]): {
  approved: number;
  failed: Array<{ sourceId: string; error: string }>;
} {
  if (entries.length < 1 || entries.length > 25) throw new Error('Bulk review accepts 1 to 25 sources.');
  const ids = new Set<string>();
  const failed: Array<{ sourceId: string; error: string }> = [];
  let approved = 0;
  const client = getDatabase().sqlite;

  for (const entry of entries) {
    if (ids.has(entry.sourceId)) {
      failed.push({ sourceId: entry.sourceId, error: 'Duplicate source identifier.' });
      continue;
    }
    ids.add(entry.sourceId);
    try {
      const source = client.prepare('SELECT id, kind FROM source_configurations WHERE id = ?').get(entry.sourceId) as { id: string; kind: string } | undefined;
      if (!source) throw new Error('Source configuration was not found.');
      const adapter = getSourceAdapter(source.kind as Parameters<typeof getSourceAdapter>[0]);
      const current = getSourceAccessPolicy(source.id);
      if (!current) throw new Error('Source access policy could not be initialized.');
      const approvalDays = Math.max(1, Math.min(730, Math.floor(entry.approvalDays ?? 90)));
      const requestsPerMinute = Math.max(1, Math.min(current.requestsPerMinute, Math.floor(entry.requestsPerMinute ?? current.requestsPerMinute)));
      const maxPages = Math.max(1, Math.min(current.maxPages, Math.floor(entry.maxPages ?? current.maxPages)));
      const capabilities = adapter.capabilities.map((capability) => ({
        capability,
        allowed: ['jobs.discover', 'jobs.fetch_details', 'jobs.store', 'jobs.display'].includes(capability),
        permissionBasis: entry.permissionBasis,
        evidenceUrl: entry.evidenceUrl
      }));
      saveSourceAccessPolicy(source.id, {
        status: 'approved',
        evidenceUrl: entry.evidenceUrl,
        termsUrl: entry.termsUrl ?? entry.evidenceUrl,
        attributionText: current.attributionText,
        retentionDays: current.retentionDays,
        requestsPerMinute,
        maxPages,
        reviewNotes: (entry.reviewNotes ?? 'Owner-confirmed batch review; verify evidence separately for this source.').slice(0, 4000),
        approvalExpiresAt: new Date(Date.now() + approvalDays * 86400000).toISOString(),
        capabilities
      });
      approved++;
    } catch (error) {
      failed.push({
        sourceId: entry.sourceId,
        error: (error instanceof Error ? error.message : 'Source policy approval failed.').slice(0, 300)
      });
    }
  }
  return { approved, failed };
}
