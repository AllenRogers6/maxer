import { parseJobContent } from '#lib/job-content.js';
import { getDatabase } from './db/index.js';
import { aggregateCrossJobRequirementGaps, findNearDuplicateJobGroups, type SavedJobRequirement } from './local-ai-intelligence.js';

export function getLocalAiSearchInsights() {
  const client = getDatabase().sqlite;
  const savedJobs = client.prepare("SELECT j.id,j.title,j.employer_name AS employerName,substr(j.description_text,1,18000) AS descriptionText FROM job_postings j JOIN job_dispositions d ON d.job_posting_id=j.id WHERE d.state='saved' AND trim(COALESCE(j.description_text,''))<>'' ORDER BY d.updated_at DESC LIMIT 150")
    .all() as Array<{ id:string; title:string; employerName:string; descriptionText:string }>;
  const requirements: SavedJobRequirement[] = [];
  for (const job of savedJobs) {
    const parsed = parseJobContent(job.descriptionText,{title:job.title});
    for (const item of parsed.items) {
      if (['visaSponsorship','clearance','application','general'].includes(item.category)) continue;
      if (item.confidence < 0.35 || item.text.trim().length < 4) continue;
      requirements.push({
        jobId:job.id,
        jobTitle:job.title,
        employerName:job.employerName,
        requirement:item.text,
        category:item.category
      });
    }
  }
  const profileRows = client.prepare("SELECT e.section,e.title,e.organization,e.value,e.source_text AS sourceText FROM resume_profile_entries e JOIN resume_profiles p ON p.id=e.profile_id WHERE p.id=1 AND p.confirmed_at IS NOT NULL ORDER BY e.section,e.sort_order LIMIT 300")
    .all() as Array<{ section:string; title:string|null; organization:string|null; value:string; sourceText:string }>;
  const confirmedProfileEntries = profileRows.flatMap((entry)=>[
    entry.title ?? '',entry.organization ?? '',entry.value,entry.sourceText
  ]).filter(Boolean);
  const confirmedProfile = client.prepare('SELECT profile_json AS profileJson FROM resume_profiles WHERE id=1 AND confirmed_at IS NOT NULL').get() as { profileJson:string }|undefined;
  if (confirmedProfile?.profileJson) {
    try {
      const parsed: unknown = JSON.parse(confirmedProfile.profileJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const profile = parsed as Record<string, unknown>;
        const collectText = (value: unknown): string[] => {
          if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
          if (Array.isArray(value)) return value.flatMap(collectText).slice(0, 400);
          if (value && typeof value === 'object') return Object.values(value as Record<string, unknown>).flatMap(collectText).slice(0, 400);
          return [];
        };
        for (const key of ['summary','experience','skills','education','certifications','projects','volunteerExperience','awards','languages']) {
          confirmedProfileEntries.push(...collectText(profile[key]));
        }
      }
    } catch { /* Structured profile entries remain the primary source of confirmed evidence. */ }
  }
  const gaps = aggregateCrossJobRequirementGaps(requirements,confirmedProfileEntries.slice(0,800),20);

  const duplicateCandidates = client.prepare("SELECT j.id,j.title,j.employer_name AS employerName,substr(j.description_text,1,12000) AS descriptionText FROM job_postings j LEFT JOIN job_dispositions d ON d.job_posting_id=j.id WHERE j.status IN ('active','unknown','stale') AND trim(COALESCE(j.description_text,''))<>'' ORDER BY CASE WHEN d.state='saved' THEN 0 WHEN d.state='seen' THEN 1 ELSE 2 END,j.last_seen_at DESC LIMIT 300")
    .all() as Array<{ id:string; title:string; employerName:string; descriptionText:string }>;
  const nearDuplicates = findNearDuplicateJobGroups(duplicateCandidates);
  const rerankerEnabled = Boolean((client.prepare('SELECT recommendation_reranker_enabled AS enabled FROM preferences WHERE id=1').get() as {enabled:number}|undefined)?.enabled);
  const rerankerCandidates = duplicateCandidates.slice(0,50).map(({id,title,employerName})=>({id,title,employerName}));
  return {
    savedJobCount:savedJobs.length,
    rerankerEnabled,
    rerankerCandidates,
    gaps,
    nearDuplicates,
    duplicateCandidateCount:duplicateCandidates.length,
    profileEntryCount:profileRows.length
  };
}
