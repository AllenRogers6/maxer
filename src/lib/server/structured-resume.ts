import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { ExtractedResumeProfile } from './resume-parsing.js';

type StructuredResumeSection = 'experience' | 'skills' | 'education' | 'certifications' | 'projects' | 'volunteer' | 'awards' | 'languages';
type StructuredResumeEntryType = 'experience' | 'experience_bullet' | 'skill' | 'education' | 'certification' | 'project' | 'volunteer' | 'award' | 'language';

export interface StructuredResumeEntry {
  id: string;
  profileId: number;
  sourceResumeId: string | null;
  sourceResumeFilename: string | null;
  origin: 'resume_import' | 'manual';
  verificationStatus: 'confirmed' | 'updated_after_confirmation';
  confirmedAt: string;
  section: StructuredResumeSection;
  entryType: StructuredResumeEntryType;
  groupId: string | null;
  sortOrder: number;
  category: string | null;
  title: string | null;
  organization: string | null;
  startDate: string | null;
  endDate: string | null;
  value: string;
  sourceText: string;
  evidenceHash: string;
}

type StructuredResumeEntryInput = Omit<
  StructuredResumeEntry,
  'id' | 'profileId' | 'sourceResumeId' | 'sourceResumeFilename' | 'origin' |
  'verificationStatus' | 'confirmedAt' | 'evidenceHash'
> & { occurrence?: number };

const BULLET = /^\s*([•●▪◦*-])\s+(.+)$/;
const DATE_RANGE = /((?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}[-/](?:0?[1-9]|1[0-2])|(?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}|\d{1,2}[/-](?:19|20)\d{2}|present|current|now)\s*(?:-|–|—|to)\s*((?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}[-/](?:0?[1-9]|1[0-2])|(?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}|\d{1,2}[/-](?:19|20)\d{2}|present|current|now)/i;

function stableId(section: string, type: string, source: string, occurrence: number): string {
  return createHash('sha256').update([section, type, source.normalize('NFKC').trim(), String(occurrence)].join('\0')).digest('hex');
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function splitEntries(value: string): string[] {
  return value.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean);
}

function splitProfileRecords(value: string): string[] {
  return value.replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((record) => record.trim())
    .filter(Boolean);
}

function sectionSeparator(section: StructuredResumeSection): string {
  return section === 'projects' || section === 'volunteer' || section === 'awards' ? '\n\n' : '\n';
}

function skillCategory(value: string): string {
  if (/\b(?:excel|sql|python|javascript|typescript|java|react|aws|azure|gcp|salesforce|jira|tableau|power\s?bi|sap|oracle|linux|git|docker|kubernetes|figma|quickbooks|workday|zendesk)\b/i.test(value)) return 'tool';
  if (/\b(?:customer|communication|leadership|organization|problem.solving|teamwork|time management|scheduling)\b/i.test(value)) return 'transferable';
  return 'domain';
}

function parseRoleHeader(value: string): {
  title: string;
  organization: string | null;
  startDate: string | null;
  endDate: string | null;
} {
  const dates = DATE_RANGE.exec(value);
  const startDate = dates?.[1] ?? null;
  const endDate = dates?.[2] ?? null;
  const heading = dates
    ? (value.slice(0, dates.index) + ' ' + value.slice(dates.index + dates[0].length))
      .replace(/\(\s*\)/g, '')
      .replace(/[\s,|—–-]+$/g, '')
      .trim()
    : value.trim();
  const parts = heading.split(/\s+(?:-|—|\|)\s+/).map((part) => part.trim()).filter(Boolean);
  return {
    title: parts.shift() ?? heading,
    organization: parts.join(' — ') || null,
    startDate,
    endDate
  };
}

export function buildStructuredResumeEntries(profile: ExtractedResumeProfile, sourceResumeId: string | null = null): StructuredResumeEntry[] {
  const result: StructuredResumeEntry[] = [];
  const add = (entry: StructuredResumeEntryInput) => {
    const { occurrence = result.length, ...value } = entry;
    result.push({
      ...value,
      id: stableId(value.section, value.entryType, value.sourceText, occurrence),
      profileId: 1,
      sourceResumeId,
      sourceResumeFilename: null,
      origin: sourceResumeId ? 'resume_import' : 'manual',
      verificationStatus: 'confirmed',
      confirmedAt: '',
      evidenceHash: hash(value.sourceText)
    });
  };

  let role: { id: string; title: string; organization: string | null; startDate: string | null; endDate: string | null; source: string; bullets: string[] } | null = null;
  const flushRole = () => {
    if (!role) return;
    add({
      section: 'experience', entryType: 'experience', groupId: role.id, sortOrder: result.length,
      category: null, title: role.title, organization: role.organization,
      startDate: role.startDate, endDate: role.endDate,
      value: [role.title, role.startDate && role.endDate ? role.startDate + ' - ' + role.endDate : ''].filter(Boolean).join('\n'),
      sourceText: role.source
    });
    for (const bullet of role.bullets) add({
      section: 'experience', entryType: 'experience_bullet', groupId: role.id, sortOrder: result.length,
      category: null, title: role.title, organization: role.organization,
      startDate: role.startDate, endDate: role.endDate, value: bullet, sourceText: bullet
    });
    role = null;
  };

  for (const line of splitEntries(profile.experience)) {
    const bullet = BULLET.exec(line);
    if (bullet) {
      if (!role) role = { id: stableId('experience', 'role', 'unassigned', result.length), title: 'Experience', organization: null, startDate: null, endDate: null, source: '', bullets: [] };
      role.bullets.push(line);
      role.source = [role.source, line].filter(Boolean).join('\n');
      continue;
    }
    const dates = DATE_RANGE.exec(line);
    const textOutsideDates = dates
      ? (line.slice(0, dates.index) + ' ' + line.slice(dates.index + dates[0].length))
        .replace(/[\s,|—–-]+/g, ' ')
        .trim()
      : '';
    const startDate = dates?.[1];
    const endDate = dates?.[2];
    if (startDate && endDate && !textOutsideDates && role) {
      role.startDate = startDate;
      role.endDate = endDate;
      role.source = [role.source, line].filter(Boolean).join('\n');
      continue;
    }
    if (dates && !textOutsideDates) continue;
    if (dates && textOutsideDates) {
      flushRole();
      const parsed = parseRoleHeader(line);
      role = {
        id: stableId('experience', 'role', line, result.length),
        title: parsed.title,
        organization: parsed.organization,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        source: line,
        bullets: []
      };
      continue;
    }
    if (role && !role.organization && !role.bullets.length) {
      role.organization = line.trim();
      role.source = [role.source, line].filter(Boolean).join('\n');
      continue;
    }
    flushRole();
    const parsed = parseRoleHeader(line);
    role = {
      id: stableId('experience', 'role', line, result.length),
      title: parsed.title,
      organization: parsed.organization,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      source: line,
      bullets: []
    };
  }
  flushRole();

  const sections: Array<{ section: StructuredResumeSection; entryType: StructuredResumeEntryType; content: string; category?: string }> = [
    { section: 'skills', entryType: 'skill', content: profile.skills },
    { section: 'education', entryType: 'education', content: profile.education },
    { section: 'certifications', entryType: 'certification', content: profile.certifications },
    { section: 'projects', entryType: 'project', content: profile.projects ?? '' },
    { section: 'volunteer', entryType: 'volunteer', content: profile.volunteerExperience ?? '' },
    { section: 'awards', entryType: 'award', content: profile.awards ?? '' },
    { section: 'languages', entryType: 'language', content: profile.languages ?? '' }
  ];
  for (const section of sections) {
    const isCollection = section.section === 'projects' || section.section === 'volunteer' || section.section === 'awards';
    const values = section.section === 'skills'
      ? [...new Set(section.content.split(/\r?\n|[,;|]/).map((value) => value.trim()).filter(Boolean))]
      : isCollection ? splitProfileRecords(section.content) : splitEntries(section.content);
    values.forEach((value, index) => {
      const category = section.entryType === 'skill' ? skillCategory(value) : null;
      add({
        section: section.section, entryType: section.entryType, groupId: null, sortOrder: index,
        category, title: null, organization: null, startDate: null, endDate: null,
        value, sourceText: value, occurrence: index
      });
    });
  }
  return result;
}

export function syncStructuredResumeProfile(
  sqlite: Database.Database,
  profile: ExtractedResumeProfile,
  sourceResumeId: string | null,
  mode: 'import' | 'update' | 'restore' = 'restore'
): number {
  const entries = buildStructuredResumeEntries(profile, sourceResumeId);
  const previousEntries = sqlite.prepare(
    'SELECT id, source_resume_id AS sourceResumeId, section, entry_type AS entryType, sort_order AS sortOrder, evidence_hash AS evidenceHash, origin, verification_status AS verificationStatus, confirmed_at AS confirmedAt FROM resume_profile_entries WHERE profile_id = 1'
  ).all() as Array<{
    id: string;
    sourceResumeId: string | null;
    section: StructuredResumeSection;
    entryType: StructuredResumeEntryType;
    sortOrder: number;
    evidenceHash: string;
    origin: 'resume_import' | 'manual';
    verificationStatus: 'confirmed' | 'updated_after_confirmation';
    confirmedAt: string;
  }>;
  const byId = new Map(previousEntries.map((entry) => [entry.id, entry]));
  const byPosition = new Map(previousEntries.map((entry) => [
    [entry.section, entry.entryType, entry.sortOrder].join('\0'),
    entry
  ]));
  const timestamp = new Date().toISOString();
  const previousSkillAssessments = mode === 'import' ? [] : sqlite.prepare(
    'SELECT skill_entry_id AS skillEntryId, proficiency_level AS proficiencyLevel, confirmed_at AS confirmedAt, created_at AS createdAt, updated_at AS updatedAt FROM resume_profile_skill_assessments'
  ).all() as Array<{
    skillEntryId: string;
    proficiencyLevel: 'foundational' | 'working' | 'proficient' | 'advanced';
    confirmedAt: string;
    createdAt: string;
    updatedAt: string;
  }>;
  const previousSkillEvidence = mode === 'import' ? [] : sqlite.prepare(
    'SELECT id, skill_entry_id AS skillEntryId, evidence_entry_id AS evidenceEntryId, confirmed_at AS confirmedAt, created_at AS createdAt, updated_at AS updatedAt FROM resume_profile_skill_evidence'
  ).all() as Array<{
    id: string;
    skillEntryId: string;
    evidenceEntryId: string;
    confirmedAt: string;
    createdAt: string;
    updatedAt: string;
  }>;

  sqlite.prepare('DELETE FROM resume_profile_entries WHERE profile_id = 1').run();
  const insert = sqlite.prepare(
    'INSERT INTO resume_profile_entries (id, profile_id, source_resume_id, section, entry_type, group_id, sort_order, category, title, organization, start_date, end_date, value, source_text, evidence_hash, origin, verification_status, confirmed_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );

  for (const entry of entries) {
    const previous = mode === 'import'
      ? undefined
      : byId.get(entry.id) ?? byPosition.get([entry.section, entry.entryType, entry.sortOrder].join('\0'));
    const changed = Boolean(previous && previous.evidenceHash !== entry.evidenceHash);
    const origin = previous?.origin ?? (
      mode === 'import' || (mode === 'restore' && sourceResumeId)
        ? 'resume_import'
        : 'manual'
    );
    const entrySourceResumeId = previous?.sourceResumeId ?? (origin === 'resume_import' ? sourceResumeId : null);
    const verificationStatus = changed ? 'updated_after_confirmation' : previous?.verificationStatus ?? 'confirmed';
    const confirmedAt = changed ? timestamp : previous?.confirmedAt || timestamp;

    insert.run(
      entry.id, entry.profileId, entrySourceResumeId, entry.section, entry.entryType, entry.groupId,
      entry.sortOrder, entry.category, entry.title, entry.organization, entry.startDate, entry.endDate,
      entry.value, entry.sourceText, entry.evidenceHash, origin, verificationStatus, confirmedAt, timestamp
    );
  }

  // Rebuilding the normalized profile cascades its evidence rows. Restore only
  // links whose stable source IDs still exist; edited or removed evidence must
  // be explicitly reviewed again. A fresh resume import resets these choices.
  const currentEntries = new Map(entries.map((entry) => [entry.id, entry]));
  const restoreAssessment = sqlite.prepare(
    'INSERT INTO resume_profile_skill_assessments (skill_entry_id, proficiency_level, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  );
  for (const assessment of previousSkillAssessments) {
    const skill = currentEntries.get(assessment.skillEntryId);
    if (skill?.section === 'skills' && skill.entryType === 'skill') {
      restoreAssessment.run(
        assessment.skillEntryId,
        assessment.proficiencyLevel,
        assessment.confirmedAt,
        assessment.createdAt,
        timestamp
      );
    }
  }

  const restoreEvidence = sqlite.prepare(
    'INSERT OR IGNORE INTO resume_profile_skill_evidence (id, skill_entry_id, evidence_entry_id, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const link of previousSkillEvidence) {
    const skill = currentEntries.get(link.skillEntryId);
    const evidence = currentEntries.get(link.evidenceEntryId);
    if (
      skill?.section === 'skills' && skill.entryType === 'skill' &&
      evidence && ['experience', 'experience_bullet', 'project'].includes(evidence.entryType)
    ) {
      restoreEvidence.run(
        link.id,
        link.skillEntryId,
        link.evidenceEntryId,
        link.confirmedAt,
        link.createdAt,
        timestamp
      );
    }
  }

  return entries.length;
}

export function listStructuredResumeEntries(sqlite: Database.Database): StructuredResumeEntry[] {
  const rows = sqlite.prepare(
    'SELECT entries.id, entries.profile_id AS profileId, entries.source_resume_id AS sourceResumeId, documents.original_filename AS sourceResumeFilename, entries.origin, entries.verification_status AS verificationStatus, entries.confirmed_at AS confirmedAt, entries.section, entries.entry_type AS entryType, entries.group_id AS groupId, entries.sort_order AS sortOrder, entries.category, entries.title, entries.organization, entries.start_date AS startDate, entries.end_date AS endDate, entries.value, entries.source_text AS sourceText, entries.evidence_hash AS evidenceHash FROM resume_profile_entries AS entries LEFT JOIN resume_documents AS documents ON documents.id = entries.source_resume_id WHERE entries.profile_id = 1 ORDER BY entries.section, entries.sort_order, entries.id'
  ).all();
  return rows as StructuredResumeEntry[];
}


export function normalizeStructuredResumeProfile(profile: ExtractedResumeProfile): ExtractedResumeProfile {
  const entries = buildStructuredResumeEntries(profile);
  const values = (section: StructuredResumeSection) => entries
    .filter((entry) => entry.section === section && (section !== 'experience' || entry.entryType === 'experience'))
    .toSorted((left, right) => left.sortOrder - right.sortOrder)
    .map((entry) => entry.sourceText)
    .filter(Boolean)
    .join(sectionSeparator(section));
  return {
    ...profile,
    skills: values('skills'),
    experience: values('experience'),
    education: values('education'),
    certifications: values('certifications'),
    projects: values('projects'),
    volunteerExperience: values('volunteer'),
    awards: values('awards'),
    languages: values('languages')
  };
}


export function restoreStructuredResumeProfile(
  profile: ExtractedResumeProfile,
  entries: StructuredResumeEntry[]
): ExtractedResumeProfile {
  if (!entries.length) return profile;
  const values = (section: StructuredResumeSection, entryType?: StructuredResumeEntryType) => {
    const selected = entries.filter((entry) =>
      entry.section === section && (!entryType || entry.entryType === entryType)
    ).toSorted((left, right) => left.sortOrder - right.sortOrder);
    return selected.length ? selected.map((entry) => entry.sourceText).join(sectionSeparator(section)) : null;
  };
  return {
    ...profile,
    skills: values('skills', 'skill') ?? profile.skills,
    experience: values('experience', 'experience') ?? profile.experience,
    education: values('education', 'education') ?? profile.education,
    certifications: values('certifications', 'certification') ?? profile.certifications,
    projects: values('projects', 'project') ?? profile.projects ?? '',
    volunteerExperience: values('volunteer', 'volunteer') ?? profile.volunteerExperience ?? '',
    awards: values('awards', 'award') ?? profile.awards ?? '',
    languages: values('languages', 'language') ?? profile.languages ?? ''
  };
}
