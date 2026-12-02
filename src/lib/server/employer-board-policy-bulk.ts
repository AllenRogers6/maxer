import { getDatabase } from './db/index.js';
import { getSourceAccessPolicies, saveSourceAccessPolicy } from './source-access.js';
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
  const currentPolicies = getSourceAccessPolicies(entries.map((entry) => entry.sourceId));

  for (const entry of entries) {
    if (ids.has(entry.sourceId)) {
      failed.push({ sourceId: entry.sourceId, error: 'Duplicate source identifier.' });
      continue;
    }
    ids.add(entry.sourceId);
    try {
      const current = currentPolicies[entry.sourceId];
      if (!current) throw new Error('Source configuration or access policy was not found.');
      const adapter = getSourceAdapter(current.sourceKind);
      const approvalDays = Math.max(1, Math.min(730, Math.floor(entry.approvalDays ?? 90)));
      const requestsPerMinute = Math.max(1, Math.min(current.requestsPerMinute, Math.floor(entry.requestsPerMinute ?? current.requestsPerMinute)));
      const maxPages = Math.max(1, Math.min(current.maxPages, Math.floor(entry.maxPages ?? current.maxPages)));
      const capabilities = adapter.capabilities.map((capability) => ({
        capability,
        allowed: ['jobs.discover', 'jobs.fetch_details', 'jobs.store', 'jobs.display'].includes(capability),
        permissionBasis: entry.permissionBasis,
        evidenceUrl: entry.evidenceUrl
      }));
      saveSourceAccessPolicy(current.sourceConfigurationId, {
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
