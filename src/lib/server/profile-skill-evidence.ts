import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { listStructuredResumeEntries, type StructuredResumeEntry } from './structured-resume.js';

export type SkillProficiencyLevel = 'foundational' | 'working' | 'proficient' | 'advanced';

export interface ProfileSkillEvidenceView {
  id: string;
  skill: string;
  category: string | null;
  proficiencyLevel: SkillProficiencyLevel | null;
  proficiencyConfirmedAt: string | null;
  evidence: Array<{
    id: string;
    entryType: 'experience_bullet' | 'project';
    title: string | null;
    organization: string | null;
    value: string;
    sourceText: string;
  }>;
}

export interface ProfileSkillEvidenceOption {
  id: string;
  entryType: 'experience_bullet' | 'project';
  title: string | null;
  organization: string | null;
  value: string;
  sourceText: string;
}

export class ProfileSkillEvidenceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ProfileSkillEvidenceError';
  }
}

function eligibleEvidence(entry: StructuredResumeEntry): boolean {
  return entry.entryType === 'experience_bullet' || entry.entryType === 'project';
}

export function listProfileSkillEvidence(): {
  skills: ProfileSkillEvidenceView[];
  evidenceOptions: ProfileSkillEvidenceOption[];
} {
  const sqlite = getDatabase().sqlite;
  const entries = listStructuredResumeEntries(sqlite);
  const skills = entries.filter((entry) => entry.section === 'skills' && entry.entryType === 'skill');
  const evidenceOptions = entries.filter(eligibleEvidence).map((entry) => ({
    id: entry.id,
    entryType: entry.entryType as 'experience_bullet' | 'project',
    title: entry.title,
    organization: entry.organization,
    value: entry.value,
    sourceText: entry.sourceText
  }));
  const assessments = sqlite.prepare(
    'SELECT skill_entry_id AS skillEntryId, proficiency_level AS proficiencyLevel, confirmed_at AS confirmedAt FROM resume_profile_skill_assessments'
  ).all() as Array<{
    skillEntryId: string;
    proficiencyLevel: SkillProficiencyLevel;
    confirmedAt: string;
  }>;
  const evidenceRows = sqlite.prepare(
    'SELECT id, skill_entry_id AS skillEntryId, evidence_entry_id AS evidenceEntryId FROM resume_profile_skill_evidence'
  ).all() as Array<{ id: string; skillEntryId: string; evidenceEntryId: string }>;
  const evidenceOrder = new Map(evidenceOptions.map((entry, index) => [entry.id, index]));
  evidenceRows.sort((left, right) =>
    (evidenceOrder.get(left.evidenceEntryId) ?? Number.MAX_SAFE_INTEGER) -
    (evidenceOrder.get(right.evidenceEntryId) ?? Number.MAX_SAFE_INTEGER) ||
    left.id.localeCompare(right.id)
  );
  const evidenceById = new Map(evidenceOptions.map((entry) => [entry.id, entry]));
  const assessmentBySkill = new Map(assessments.map((entry) => [entry.skillEntryId, entry]));
  const linksBySkill = new Map<string, ProfileSkillEvidenceView['evidence']>();
  for (const link of evidenceRows) {
    const evidence = evidenceById.get(link.evidenceEntryId);
    if (!evidence) continue;
    const links = linksBySkill.get(link.skillEntryId) ?? [];
    links.push({
      id: evidence.id,
      entryType: evidence.entryType,
      title: evidence.title,
      organization: evidence.organization,
      value: evidence.value,
      sourceText: evidence.sourceText
    });
    linksBySkill.set(link.skillEntryId, links);
  }

  return {
    skills: skills.map((entry) => {
      const assessment = assessmentBySkill.get(entry.id);
      return {
        id: entry.id,
        skill: entry.value,
        category: entry.category,
        proficiencyLevel: assessment?.proficiencyLevel ?? null,
        proficiencyConfirmedAt: assessment?.confirmedAt ?? null,
        evidence: linksBySkill.get(entry.id) ?? []
      };
    }),
    evidenceOptions
  };
}

export function saveProfileSkillEvidence(input: {
  skillEntryId: string;
  proficiencyLevel: SkillProficiencyLevel | null;
  evidenceEntryIds: string[];
  reviewed: boolean;
}): ProfileSkillEvidenceView {
  if (input.reviewed !== true) {
    throw new ProfileSkillEvidenceError('Review and confirm your self-assessed proficiency and evidence links before saving.', 400);
  }
  if (input.evidenceEntryIds.length > 12 || new Set(input.evidenceEntryIds).size !== input.evidenceEntryIds.length) {
    throw new ProfileSkillEvidenceError('Choose up to 12 distinct work or project evidence records.', 400);
  }

  const sqlite = getDatabase().sqlite;
  const entries = listStructuredResumeEntries(sqlite);
  const skill = entries.find((entry) => entry.id === input.skillEntryId);
  if (!skill || skill.section !== 'skills' || skill.entryType !== 'skill') {
    throw new ProfileSkillEvidenceError('The selected skill is no longer in the confirmed profile.', 409);
  }
  const evidence = input.evidenceEntryIds.map((id) => {
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry || !eligibleEvidence(entry)) {
      throw new ProfileSkillEvidenceError('Choose evidence from a specific work-history bullet or project in the confirmed profile.', 400);
    }
    return entry;
  });

  const timestamp = new Date().toISOString();
  sqlite.transaction(() => {
    if (input.proficiencyLevel) {
      sqlite.prepare(
        'INSERT INTO resume_profile_skill_assessments (skill_entry_id, proficiency_level, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(skill_entry_id) DO UPDATE SET proficiency_level = excluded.proficiency_level, confirmed_at = excluded.confirmed_at, updated_at = excluded.updated_at'
      ).run(input.skillEntryId, input.proficiencyLevel, timestamp, timestamp, timestamp);
    } else {
      sqlite.prepare('DELETE FROM resume_profile_skill_assessments WHERE skill_entry_id = ?').run(input.skillEntryId);
    }

    sqlite.prepare('DELETE FROM resume_profile_skill_evidence WHERE skill_entry_id = ?').run(input.skillEntryId);
    const insert = sqlite.prepare(
      'INSERT INTO resume_profile_skill_evidence (id, skill_entry_id, evidence_entry_id, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const entry of evidence) {
      insert.run(randomUUID(), input.skillEntryId, entry.id, timestamp, timestamp, timestamp);
    }
  }).immediate();

  const saved = listProfileSkillEvidence().skills.find((entry) => entry.id === input.skillEntryId);
  if (!saved) throw new ProfileSkillEvidenceError('The skill evidence was saved but could not be reloaded.', 500);
  return saved;
}
