import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getDatabase } from './db/index.js';
import { updateConfirmedResumeProfile } from './resumes.js';
import { listStructuredResumeEntries } from './structured-resume.js';
import {
  listProfileSkillEvidence,
  ProfileSkillEvidenceError,
  saveProfileSkillEvidence
} from './profile-skill-evidence.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const profile: ExtractedResumeProfile = {
  fullName: 'Jordan Taylor',
  email: 'jordan@example.com',
  phone: '',
  location: 'Minneapolis, MN',
  summary: 'Operations professional.',
  skills: 'Microsoft Excel\nScheduling',
  experience: [
    'Administrative Assistant — Northstar Services | 2022 - Present',
    '• Maintained spreadsheet reports and reconciled daily records.',
    '• Coordinated appointments and updated shared calendars.'
  ].join('\n'),
  education: 'High School Diploma',
  certifications: '',
  projects: [
    'Inventory reporting dashboard',
    'Role / context: Developer',
    '• Built a spreadsheet-based inventory reporting dashboard.'
  ].join('\n')
};

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-profile-skill-evidence-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
  updateConfirmedResumeProfile(profile);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('profile skill proficiency and source relationships', () => {
  it('requires an explicit review before persisting self-assessment', () => {
    const entries = listStructuredResumeEntries(getDatabase().sqlite);
    const skill = entries.find((entry) => entry.value === 'Microsoft Excel')!;
    const bullet = entries.find((entry) => entry.entryType === 'experience_bullet')!;

    expect(() => saveProfileSkillEvidence({
      skillEntryId: skill.id,
      proficiencyLevel: 'proficient',
      evidenceEntryIds: [bullet.id],
      reviewed: false
    })).toThrow(ProfileSkillEvidenceError);
  });

  it('stores self-assessed proficiency and direct work/project evidence links', () => {
    const entries = listStructuredResumeEntries(getDatabase().sqlite);
    const skill = entries.find((entry) => entry.value === 'Microsoft Excel')!;
    const bullet = entries.find((entry) => entry.entryType === 'experience_bullet')!;
    const project = entries.find((entry) => entry.entryType === 'project')!;

    const saved = saveProfileSkillEvidence({
      skillEntryId: skill.id,
      proficiencyLevel: 'proficient',
      evidenceEntryIds: [bullet.id, project.id],
      reviewed: true
    });

    expect(saved).toMatchObject({
      id: skill.id,
      skill: 'Microsoft Excel',
      proficiencyLevel: 'proficient'
    });
    expect(saved.proficiencyConfirmedAt).toBeTruthy();
    expect(saved.evidence.map((entry) => entry.id)).toEqual([bullet.id, project.id]);
    expect(listProfileSkillEvidence().evidenceOptions.map((entry) => entry.id)).toEqual(
      expect.arrayContaining([bullet.id, project.id])
    );
  });

  it('preserves unchanged relationships across profile edits and drops changed evidence', () => {
    const entries = listStructuredResumeEntries(getDatabase().sqlite);
    const skill = entries.find((entry) => entry.value === 'Microsoft Excel')!;
    const bullet = entries.find((entry) => entry.entryType === 'experience_bullet')!;
    saveProfileSkillEvidence({
      skillEntryId: skill.id,
      proficiencyLevel: 'working',
      evidenceEntryIds: [bullet.id],
      reviewed: true
    });

    updateConfirmedResumeProfile({ ...profile, summary: 'Updated summary.' });
    expect(listProfileSkillEvidence().skills.find((entry) => entry.id === skill.id)?.evidence)
      .toHaveLength(1);

    updateConfirmedResumeProfile({
      ...profile,
      summary: 'Updated summary.',
      experience: profile.experience.replace(
        'Maintained spreadsheet reports and reconciled daily records.',
        'Maintained new spreadsheet reports and reconciled daily records.'
      )
    });
    expect(listProfileSkillEvidence().skills.find((entry) => entry.id === skill.id)?.evidence)
      .toHaveLength(0);
  });

  it('rejects a skill linked to another skill or an unrelated profile record', () => {
    const entries = listStructuredResumeEntries(getDatabase().sqlite);
    const skill = entries.find((entry) => entry.value === 'Microsoft Excel')!;
    const otherSkill = entries.find((entry) => entry.value === 'Scheduling')!;

    expect(() => saveProfileSkillEvidence({
      skillEntryId: skill.id,
      proficiencyLevel: 'working',
      evidenceEntryIds: [otherSkill.id],
      reviewed: true
    })).toThrow(/work-history bullet or project/);
  });

  it('allows an explicit reset to not assessed and removes old links', () => {
    const entries = listStructuredResumeEntries(getDatabase().sqlite);
    const skill = entries.find((entry) => entry.value === 'Microsoft Excel')!;
    const bullet = entries.find((entry) => entry.entryType === 'experience_bullet')!;
    saveProfileSkillEvidence({
      skillEntryId: skill.id,
      proficiencyLevel: 'advanced',
      evidenceEntryIds: [bullet.id],
      reviewed: true
    });
    const reset = saveProfileSkillEvidence({
      skillEntryId: skill.id,
      proficiencyLevel: null,
      evidenceEntryIds: [],
      reviewed: true
    });
    expect(reset.proficiencyLevel).toBeNull();
    expect(reset.proficiencyConfirmedAt).toBeNull();
    expect(reset.evidence).toEqual([]);
  });
});
