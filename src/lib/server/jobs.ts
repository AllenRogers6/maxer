import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { fetchSourceJobs, isSafeJobUrl, type RemoteJob, type SourceConfig } from './sources.js';

export interface SearchPreferences {
  locationLabel: string;
  employmentTypes: string[];
  includeRemote: boolean;
  includeContract: boolean;
  minimumPayCents: number | null;
}

export interface ScoredJob {
  score: number;
  breakdown: Record<string, number>;
  reasons: string[];
  excluded: boolean;
  exclusionReason: string | null;
}

const nowIso = () => new Date().toISOString();

export function canonicalJobKey(employer: string, title: string, location: string | null): string {
  const normalize = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return [normalize(employer), normalize(title), normalize(location ?? '')].join('|');
}

export function scoreJob(job: Pick<RemoteJob, 'title' | 'employerName' | 'locationText' | 'employmentType' | 'employmentRelationship' | 'workArrangement' | 'descriptionText' | 'postedAt'>, preferences: SearchPreferences): ScoredJob {
  const text = [job.title, job.descriptionText ?? '', job.employmentType ?? '', job.employmentRelationship ?? ''].join(' ').toLowerCase();
  const temporary = /\b(temporary|temp-to-hire|seasonal|day labor|gig work|independent contractor)\b/.test(text);
  const contract = /\b(contract role|contract position|1099)\b/.test(text) || job.employmentType === 'contract';
  const unpaid = /\b(unpaid|volunteer position|unpaid internship)\b/.test(text);
  const excluded = unpaid || ((temporary || contract) && !preferences.includeContract);
  const exclusionReason = unpaid ? 'Unpaid work' : temporary ? 'Temporary or seasonal work' : contract ? 'Contract work' : null;

  const breakdown: Record<string, number> = {};
  const reasons: string[] = [];
  const entry = /\b(entry.level|no experience|no prior experience|training provided|will train|trainee|junior)\b/.test(text) ? 20 : /\b(5\+ years|7\+ years|10\+ years|bachelor.s required|master.s required)\b/.test(text) ? 5 : 12;
  breakdown.entryLevel = entry;
  if (entry >= 18) reasons.push('Entry-level or training language is present');

  const stability = job.employmentRelationship === 'permanent' ? 20 : job.employmentRelationship === 'temporary' || job.employmentRelationship === 'contract' ? 0 : 12;
  breakdown.stability = stability;
  if (stability === 20) reasons.push('Regular or permanent employment is identified');

  const location = (job.locationText ?? '').toLowerCase();
  const locality = preferences.locationLabel.toLowerCase().split(/[–,-]/).map((part) => part.trim()).filter((part) => part.length > 2);
  const locationScore = location && locality.some((part) => location.includes(part)) ? 15 : 8;
  breakdown.location = locationScore;
  if (locationScore === 15) reasons.push('Location matches the selected search area');

  const education = /\b(high school|ged|no degree|no diploma required|degree not required)\b/.test(text) ? 15 : /\b(bachelor.s degree required|master.s degree required|phd required)\b/.test(text) ? 3 : 9;
  breakdown.education = education;
  if (education === 15) reasons.push('High-school-level or no-degree requirement is indicated');

  const employment = job.employmentType && preferences.employmentTypes.includes(job.employmentType) ? 10 : job.employmentType ? 3 : 7;
  breakdown.employmentType = employment;
  if (employment === 10) reasons.push('Employment type matches your preferences');

  breakdown.pay = 6;
  let freshness = 6;
  if (job.postedAt) {
    const ageDays = (Date.now() - Date.parse(job.postedAt)) / 86400000;
    if (Number.isFinite(ageDays) && ageDays >= 0 && ageDays <= 14) freshness = 10;
    else if (Number.isFinite(ageDays) && ageDays <= 30) freshness = 8;
  }
  breakdown.freshness = freshness;
  const score = Math.max(0, Math.min(100, Object.values(breakdown).reduce((sum, value) => sum + value, 0)));
  return { score, breakdown, reasons, excluded, exclusionReason };
}

function getPreferences(): SearchPreferences {
  const row = getDatabase().sqlite.prepare('SELECT location_label, employment_types_json, include_remote, include_contract, minimum_pay_cents FROM preferences WHERE id = 1').get() as {
    location_label: string; employment_types_json: string; include_remote: number; include_contract: number; minimum_pay_cents: number | null;
  } | undefined;
  let employmentTypes = ['fulltime', 'parttime'];
  try {
    const parsed: unknown = JSON.parse(row?.employment_types_json ?? '["fulltime","parttime"]');
    if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'string')) employmentTypes = parsed;
  } catch { /* Keep safe defaults when stored preference data is invalid. */ }
  return { locationLabel: row?.location_label ?? 'Minneapolis–Saint Paul, MN', employmentTypes, includeRemote: Boolean(row?.include_remote), includeContract: Boolean(row?.include_contract), minimumPayCents: row?.minimum_pay_cents ?? null };
}

export function listSources() {
  return getDatabase().sqlite.prepare('SELECT id, kind, display_name AS displayName, identifier, enabled, last_success_at AS lastSuccessAt, last_error_at AS lastErrorAt, last_error_code AS lastErrorCode FROM source_configurations ORDER BY display_name').all();
}

export function addSource(input: { kind: 'greenhouse' | 'lever'; displayName: string; identifier: string }) {
  const id = randomUUID();
  getDatabase().sqlite.prepare('INSERT INTO source_configurations (id, kind, display_name, identifier, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)').run(id, input.kind, input.displayName, input.identifier, nowIso());
  return { id };
}

export function listJobs(limit = 50) {
  return getDatabase().sqlite.prepare(`
    SELECT j.id, j.title, j.employer_name AS employerName, j.location_text AS locationText,
      j.employment_type AS employmentType, j.work_arrangement AS workArrangement,
      j.pay_min_cents AS payMinCents, j.pay_max_cents AS payMaxCents, j.description_text AS descriptionText,
      j.manual_url AS manualUrl, j.posted_at AS postedAt, j.status, j.first_seen_at AS firstSeenAt, j.last_seen_at AS lastSeenAt,
      m.score, m.reasons_json AS reasonsJson, d.state AS disposition,
      COALESCE(j.manual_url, (SELECT source_url FROM job_source_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1)) AS sourceUrl,
      (SELECT apply_url FROM job_source_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC LIMIT 1) AS applyUrl
    FROM job_postings j
    LEFT JOIN job_matches m ON m.job_posting_id = j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id = j.id
    WHERE COALESCE(d.state, '') != 'hidden'
    ORDER BY COALESCE(m.score, 0) DESC, j.last_seen_at DESC
    LIMIT ?
  `).all(Math.max(1, Math.min(limit, 100)));
}

export function updateDisposition(jobId: string, state: 'saved' | 'hidden' | 'seen' | 'applied') {
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(jobId)) return false;
  client.prepare(`INSERT INTO job_dispositions (id, job_posting_id, state, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(job_posting_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`).run(randomUUID(), jobId, state, nowIso());
  return true;
}

export function addManualJob(input: { title: string; employerName: string; locationText: string; url: string; descriptionText?: string }) {
  if (!isSafeJobUrl(input.url)) throw new Error('Job URL must use HTTPS.');
  const client = getDatabase().sqlite;
  const key = canonicalJobKey(input.employerName, input.title, input.locationText || null);
  const existing = client.prepare('SELECT id FROM job_postings WHERE canonical_key = ?').get(key) as { id: string } | undefined;
  const id = existing?.id ?? randomUUID();
  const time = nowIso();
  if (existing) {
    client.prepare('UPDATE job_postings SET title = ?, employer_name = ?, location_text = ?, manual_url = ?, description_text = COALESCE(?, description_text), last_seen_at = ? WHERE id = ?').run(input.title, input.employerName, input.locationText || null, input.url, input.descriptionText ?? null, time, id);
  } else {
    client.prepare('INSERT INTO job_postings (id, canonical_key, title, employer_name, location_text, description_text, manual_url, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, "unknown", ?, ?)').run(id, key, input.title, input.employerName, input.locationText || null, input.descriptionText ?? null, input.url, time, time);
  }
  client.prepare('INSERT INTO job_matches (id, job_posting_id, score, breakdown_json, reasons_json, scoring_version, evaluated_at) VALUES (?, ?, 50, "{}", "[]", 1, ?) ON CONFLICT(job_posting_id) DO NOTHING').run(randomUUID(), id, time);
  return { id };
}

export async function runSearch(): Promise<{ id: string; status: string; sourceCount: number; resultCount: number; errorCount: number }> {
  const client = getDatabase().sqlite;
  const runId = randomUUID();
  const startedAt = nowIso();
  const sources = client.prepare('SELECT id, kind, display_name AS displayName, identifier, enabled FROM source_configurations WHERE enabled = 1 ORDER BY display_name').all() as SourceConfig[];
  client.prepare('INSERT INTO search_runs (id, status, started_at, source_count) VALUES (?, ?, ?, ?)').run(runId, 'running', startedAt, sources.length);
  const fetched = await Promise.all(sources.map(async (source) => {
    try { return { source, jobs: await fetchSourceJobs(source), error: null as string | null }; }
    catch (error) { return { source, jobs: [] as RemoteJob[], error: error instanceof Error ? error.message.slice(0, 250) : 'Source request failed.' }; }
  }));
  const pref = getPreferences();
  let resultCount = 0;
  let errorCount = 0;
  for (const result of fetched) {
    const retrievedAt = nowIso();
    if (result.error) {
      errorCount++;
      client.prepare('UPDATE source_configurations SET last_error_at = ?, last_error_code = ? WHERE id = ?').run(retrievedAt, 'FETCH_FAILED', result.source.id);
      continue;
    }
    client.prepare('UPDATE source_configurations SET last_success_at = ?, last_error_at = NULL, last_error_code = NULL WHERE id = ?').run(retrievedAt, result.source.id);
    for (const job of result.jobs) {
      const match = scoreJob(job, pref);
      if (match.excluded) continue;
      const key = canonicalJobKey(job.employerName, job.title, job.locationText);
      const prior = client.prepare('SELECT id FROM job_postings WHERE canonical_key = ?').get(key) as { id: string } | undefined;
      const jobId = prior?.id ?? randomUUID();
      if (prior) {
        client.prepare(`UPDATE job_postings SET employment_type = COALESCE(?, employment_type), employment_relationship = COALESCE(?, employment_relationship),
          work_arrangement = COALESCE(?, work_arrangement), description_text = COALESCE(?, description_text),
          posted_at = COALESCE(?, posted_at), status = 'active', last_seen_at = ?, last_verified_at = ? WHERE id = ?`)
          .run(job.employmentType, job.employmentRelationship, job.workArrangement, job.descriptionText, job.postedAt, retrievedAt, retrievedAt, jobId);
      } else {
        client.prepare(`INSERT INTO job_postings (id, canonical_key, title, employer_name, location_text, employment_type, employment_relationship,
          work_arrangement, description_text, posted_at, status, first_seen_at, last_seen_at, last_verified_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`)
          .run(jobId, key, job.title, job.employerName, job.locationText, job.employmentType, job.employmentRelationship, job.workArrangement, job.descriptionText, job.postedAt, retrievedAt, retrievedAt, retrievedAt);
      }
      client.prepare(`INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(source_configuration_id, source_job_id) DO UPDATE SET job_posting_id = excluded.job_posting_id,
        source_url = excluded.source_url, apply_url = excluded.apply_url, retrieved_at = excluded.retrieved_at`)
        .run(randomUUID(), jobId, result.source.id, job.sourceJobId, job.sourceUrl, job.applyUrl, retrievedAt);
      client.prepare(`INSERT INTO job_matches (id, job_posting_id, score, breakdown_json, reasons_json, scoring_version, evaluated_at)
        VALUES (?, ?, ?, ?, ?, 1, ?)
        ON CONFLICT(job_posting_id) DO UPDATE SET score = excluded.score, breakdown_json = excluded.breakdown_json,
        reasons_json = excluded.reasons_json, evaluated_at = excluded.evaluated_at`)
        .run(randomUUID(), jobId, match.score, JSON.stringify(match.breakdown), JSON.stringify(match.reasons), retrievedAt);
      resultCount++;
    }
  }
  const status = sources.length > 0 && errorCount === sources.length ? 'failed' : errorCount ? 'partial' : 'completed';
  client.prepare('UPDATE search_runs SET status = ?, completed_at = ?, result_count = ?, error_count = ? WHERE id = ?')
    .run(status, nowIso(), resultCount, errorCount, runId);
  return { id: runId, status, sourceCount: sources.length, resultCount, errorCount };
}

export function listApplications() {
  return getDatabase().sqlite.prepare(`SELECT a.id, a.status, a.applied_at AS appliedAt, a.follow_up_at AS followUpAt,
    a.notes, a.updated_at AS updatedAt, j.title, j.employer_name AS employerName, j.location_text AS locationText
    FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
    ORDER BY CASE WHEN a.follow_up_at IS NULL THEN 1 ELSE 0 END, a.follow_up_at, a.updated_at DESC`).all();
}

export function createApplication(jobId: string) {
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(jobId)) throw new Error('Job was not found.');
  const id = randomUUID();
  const time = nowIso();
  client.transaction(() => {
    client.prepare('INSERT INTO applications (id, job_posting_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, jobId, 'saved', time, time);
    client.prepare('INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at) VALUES (?, ?, NULL, ?, ?)').run(randomUUID(), id, 'saved', time);
    updateDisposition(jobId, 'saved');
  })();
  return { id };
}

export function updateApplication(id: string, input: { status?: string; followUpAt?: string | null; notes?: string | null }) {
  const client = getDatabase().sqlite;
  const current = client.prepare('SELECT status, follow_up_at, notes FROM applications WHERE id = ?').get(id) as { status: string; follow_up_at: string | null; notes: string | null } | undefined;
  if (!current) return false;
  const status = input.status ?? current.status;
  const followUpAt = input.followUpAt === undefined ? current.follow_up_at : input.followUpAt;
  const notes = input.notes === undefined ? current.notes : input.notes;
  const time = nowIso();
  client.transaction(() => {
    client.prepare('UPDATE applications SET status = ?, follow_up_at = ?, notes = ?, applied_at = CASE WHEN ? = "applied" THEN COALESCE(applied_at, ?) ELSE applied_at END, updated_at = ? WHERE id = ?')
      .run(status, followUpAt, notes, status, time, time, id);
    if (status !== current.status) {
      client.prepare('INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at) VALUES (?, ?, ?, ?, ?)')
        .run(randomUUID(), id, current.status, status, time);
    }
  })();
  return true;
}
