import { z } from 'zod';
import { detectEmployerBoardFromUrl } from './source-discovery.js';
import type { SourceKind } from './sources.js';
import { getDatabase } from './db/index.js';

export function isDiscoverySampleOnDomain(value: string, domain: string): boolean {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && (hostname === domain || hostname === 'www.' + domain);
  } catch {
    return false;
  }
}

export const employerDiscoveryImportSchema = z.object({
  candidates: z.array(z.object({
    domain: z.string().trim().toLowerCase().min(3).max(253)
      .regex(/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/),
    jobPostingRecords: z.number().int().min(0).max(10000000),
    samples: z.array(z.string().url().max(2048)).max(5).default([]),
    files: z.array(z.string().trim().max(200)).max(100).default([])
  }).strict().superRefine((candidate, context) => {
    for (const sample of candidate.samples) {
      if (!isDiscoverySampleOnDomain(sample, candidate.domain)) {
        context.addIssue({
          code: 'custom',
          path: ['samples'],
          message: 'Sample URL must be HTTPS on the discovered domain.'
        });
        return;
      }
    }
  })).min(1).max(1000),
  sourceRelease: z.string().trim().min(1).max(100).default('wdc-jobposting')
}).strict();

export interface ResolvedEmployerDiscovery {
  kind: SourceKind | 'career_page';
  identifier: string;
  listingUrl: string;
  providerDetected: boolean;
}

export function resolveEmployerDiscovery(sampleUrl: string, domain: string): ResolvedEmployerDiscovery | null {
  if (!isDiscoverySampleOnDomain(sampleUrl, domain)) return null;
  const detected = detectEmployerBoardFromUrl(sampleUrl);
  return {
    kind: detected?.kind ?? 'career_page',
    identifier: detected?.identifier ?? sampleUrl,
    listingUrl: sampleUrl,
    providerDetected: Boolean(detected)
  };
}


export function recordEmployerDiscoveryFromJobPosting(value: string | null | undefined, companyName: string): string | null {
  if (!value || typeof companyName !== 'string' || !companyName.trim() || companyName.length > 200) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname.length > 253) return null;
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  const sharedHosts = [
    'boards.greenhouse.io', 'job-boards.greenhouse.io', 'boards-api.greenhouse.io',
    'jobs.lever.co', 'jobs.ashbyhq.com', 'careers.smartrecruiters.com',
    'jobs.smartrecruiters.com', 'apply.workable.com', 'ats.rippling.com',
    'recruiting.paylocity.com', 'governmentjobs.com', 'successfactors.com',
    'indeed.com', 'linkedin.com', 'glassdoor.com', 'ziprecruiter.com',
    'monster.com', 'careerbuilder.com', 'adzuna.com', 'jooble.org',
    'successfactors.eu', 'successfactors.uk', 'successfactors.de', 'successfactors.cn',
    'jobs2web.com', 'jobs.hr.cloud.sap', 'recruiting.ultipro.com',
    'talent.com', 'simplyhired.com', 'usajobs.gov'
  ];
  if (sharedHosts.some((host) => hostname === host || hostname.endsWith('.' + host))) return null;
  const domain = hostname.replace(/^www\./, '');
  if (!/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return null;
  url.hash = '';
  const sampleUrl = url.toString().slice(0, 2048);
  const detected = resolveEmployerDiscovery(sampleUrl, domain);
  if (!detected) return null;
  const inferredName = companyName.trim().slice(0, 200);
  const displayName = inferredName.toLowerCase() === domain.toLowerCase() ? null : inferredName;
  const careerUrl: string | null = null;
  const now = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'INSERT INTO employer_board_discoveries (' +
    'domain, sample_url, job_posting_records, samples_json, files_json, source_release, ' +
    'first_seen_at, last_seen_at, resolved_kind, resolved_identifier, resolution_status, ' +
    'last_resolved_at, display_name, canonical_careers_url, name_source' +
    ') VALUES (?, ?, 1, ?, \'[]\', \'live-posting-discovery\', ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(domain) DO UPDATE SET ' +
    'sample_url = CASE WHEN excluded.resolved_kind IS NOT NULL THEN excluded.sample_url ELSE employer_board_discoveries.sample_url END, ' +
    'last_seen_at = excluded.last_seen_at, ' +
    'job_posting_records = MIN(employer_board_discoveries.job_posting_records + 1, 10000000), ' +
    'resolved_kind = COALESCE(excluded.resolved_kind, employer_board_discoveries.resolved_kind), ' +
    'resolved_identifier = COALESCE(excluded.resolved_identifier, employer_board_discoveries.resolved_identifier), ' +
    'resolution_status = CASE WHEN excluded.resolved_kind IS NOT NULL THEN \'provider_detected\' ELSE employer_board_discoveries.resolution_status END, ' +
    'last_resolved_at = CASE WHEN excluded.resolved_kind IS NOT NULL THEN excluded.last_resolved_at ELSE employer_board_discoveries.last_resolved_at END, ' +
    'display_name = CASE WHEN excluded.display_name IS NOT NULL THEN excluded.display_name ELSE employer_board_discoveries.display_name END, ' +
    'canonical_careers_url = COALESCE(excluded.canonical_careers_url, employer_board_discoveries.canonical_careers_url), ' +
    'name_source = CASE WHEN excluded.display_name IS NOT NULL THEN \'job_posting\' ELSE employer_board_discoveries.name_source END'
  ).run(
    domain, sampleUrl, JSON.stringify([sampleUrl]), now, now,
    detected.providerDetected ? detected.kind : null,
    detected.providerDetected ? detected.identifier : null,
    detected.providerDetected ? 'provider_detected' : 'career_page_candidate',
    now, displayName, careerUrl, displayName ? 'job_posting' : null
  );
  return domain;
}


export type EmployerDiscoveryImport = z.infer<typeof employerDiscoveryImportSchema>;

export function importEmployerDiscoveries(input: EmployerDiscoveryImport): number {
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  const insert = client.prepare(`
    INSERT INTO employer_board_discoveries (
      domain, sample_url, job_posting_records, samples_json, files_json, source_release,
      first_seen_at, last_seen_at, resolved_kind, resolved_identifier, resolution_status, last_resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(domain) DO UPDATE SET
      sample_url = CASE
        WHEN excluded.source_release <> employer_board_discoveries.source_release
          OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records
        THEN excluded.sample_url ELSE employer_board_discoveries.sample_url END,
      job_posting_records = CASE
        WHEN excluded.source_release <> employer_board_discoveries.source_release
        THEN excluded.job_posting_records
        ELSE MAX(employer_board_discoveries.job_posting_records, excluded.job_posting_records) END,
      samples_json = CASE
        WHEN excluded.source_release <> employer_board_discoveries.source_release
          OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records
        THEN excluded.samples_json ELSE employer_board_discoveries.samples_json END,
      files_json = CASE
        WHEN excluded.source_release <> employer_board_discoveries.source_release
          OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records
        THEN excluded.files_json ELSE employer_board_discoveries.files_json END,
      source_release = excluded.source_release,
      last_seen_at = excluded.last_seen_at,
      resolved_kind = CASE
        WHEN excluded.source_release <> employer_board_discoveries.source_release
          OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records
        THEN excluded.resolved_kind ELSE employer_board_discoveries.resolved_kind END,
      resolved_identifier = CASE
        WHEN excluded.source_release <> employer_board_discoveries.source_release
          OR excluded.job_posting_records >= employer_board_discoveries.job_posting_records
        THEN excluded.resolved_identifier ELSE employer_board_discoveries.resolved_identifier END,
      resolution_status = excluded.resolution_status,
      last_resolved_at = excluded.last_resolved_at
  `);
  return client.transaction(() => {
    for (const candidate of input.candidates) {
      const sampleUrl = candidate.samples[0] ?? 'https://' + candidate.domain + '/';
      const resolved = resolveEmployerDiscovery(sampleUrl, candidate.domain);
      if (!resolved) throw new Error('WDC sample URL could not be resolved safely.');
      insert.run(
        candidate.domain, sampleUrl, candidate.jobPostingRecords,
        JSON.stringify(candidate.samples), JSON.stringify(candidate.files), input.sourceRelease,
        now, now, resolved.providerDetected ? resolved.kind : null, resolved.identifier,
        resolved.providerDetected ? 'provider_detected' : 'career_page_candidate', now
      );
    }
    return input.candidates.length;
  })();
}
