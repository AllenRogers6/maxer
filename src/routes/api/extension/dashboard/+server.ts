import { json } from '@sveltejs/kit';
import { authenticateBrowserExtension } from '#lib/server/browser-extension-connections.js';
import { getDatabase } from '#lib/server/db/index.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ request }) => {
  const connection = authenticateBrowserExtension(request);
  if (!connection) return json({ error: 'Invalid or revoked Maxer extension connection.' }, { status: 401 });
  if (!connection.permissions.includes('jobs:read')) return json({ error: 'This connection does not have permission to read jobs.' }, { status: 403 });
  const client = getDatabase().sqlite;
  const jobs = client.prepare(`
    SELECT j.id, j.title, j.employer_name AS employerName, j.location_text AS locationText,
      COALESCE(j.manual_url, (SELECT source_url FROM job_source_records WHERE job_posting_id = j.id ORDER BY retrieved_at DESC LIMIT 1)) AS url,
      d.state AS disposition, j.updated_at AS updatedAt
    FROM job_postings j
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    ORDER BY COALESCE(d.updated_at, j.updated_at, j.last_seen_at) DESC
    LIMIT 20
  `).all() as Array<Record<string, unknown>>;
  const applications = client.prepare(`
    SELECT a.id, a.status, a.applied_at AS appliedAt, a.updated_at AS updatedAt,
      j.id AS jobId, j.title, j.employer_name AS employerName
    FROM applications a
    JOIN job_postings j ON j.id = a.job_posting_id
    ORDER BY a.updated_at DESC
    LIMIT 12
  `).all() as Array<Record<string, unknown>>;
  const counts = client.prepare(`
    SELECT
      (SELECT COUNT(*) FROM job_dispositions WHERE state = 'saved') AS savedJobs,
      (SELECT COUNT(*) FROM applications) AS applications,
      (SELECT COUNT(*) FROM applications WHERE applied_at IS NOT NULL) AS applied
  `).get() as { savedJobs: number; applications: number; applied: number };
  return json({ counts, jobs, applications });
};
